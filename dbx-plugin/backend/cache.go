package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/crypto/scrypt"
)

const cacheSaltSize = 16

type tokenCache struct {
	path string
	salt []byte
	aad  []byte
	aead cipher.AEAD
}

func openTokenCache(dir, id, username, password string) (*tokenCache, []json.RawMessage, error) {
	if dir == "" {
		return nil, nil, nil
	}
	name := sha256.Sum256([]byte(id))
	path := filepath.Join(dir, "tokens-"+hex.EncodeToString(name[:])+".bin")
	data, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, nil, err
	}
	salt := make([]byte, cacheSaltSize)
	if len(data) >= len(salt) {
		copy(salt, data)
	} else if _, err := rand.Read(salt); err != nil {
		return nil, nil, err
	}

	credentials, err := json.Marshal([2]string{username, password})
	if err != nil {
		return nil, nil, err
	}
	key, err := scrypt.Key(credentials, salt, 32768, 8, 1, 32)
	if err != nil {
		return nil, nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, nil, err
	}
	cache := &tokenCache{path: path, salt: salt, aead: aead, aad: []byte("xz-auth-cache-v1:" + id)}
	header := cacheSaltSize + aead.NonceSize()
	var items []json.RawMessage
	if len(data) >= header+aead.Overhead() {
		plain, err := aead.Open(nil, data[cacheSaltSize:header], data[header:], cache.aad)
		if err == nil && json.Unmarshal(plain, &items) != nil {
			items = nil
		}
	}
	return cache, items, nil
}

func (cache *tokenCache) write(items []json.RawMessage) error {
	plain, err := json.Marshal(items)
	if err != nil {
		return err
	}
	nonce := make([]byte, cache.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return err
	}
	data := append(append([]byte(nil), cache.salt...), nonce...)
	data = cache.aead.Seal(data, nonce, plain, cache.aad)

	dir := filepath.Dir(cache.path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	temp, err := os.CreateTemp(dir, ".tokens-")
	if err != nil {
		return err
	}
	defer os.Remove(temp.Name())
	if _, err := temp.Write(data); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Sync(); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	return os.Rename(temp.Name(), cache.path)
}

func (state *sessionState) storeItems(items []json.RawMessage) {
	state.items = items
	if state.cache != nil {
		if err := state.cache.write(items); err != nil {
			log.Printf("cannot write MFA cache: %v", err)
		}
	}
}

func (state *sessionState) cacheOrder(ids []string) {
	if state.items == nil || len(ids) != len(state.items) {
		return
	}
	byID := make(map[string]json.RawMessage, len(ids))
	for _, item := range state.items {
		var token struct {
			ID string `json:"_id"`
		}
		if err := json.Unmarshal(item, &token); err != nil || token.ID == "" {
			return
		}
		byID[strings.ToLower(token.ID)] = item
	}
	ordered := make([]json.RawMessage, 0, len(ids))
	for _, id := range ids {
		item, exists := byID[strings.ToLower(id)]
		if !exists {
			return
		}
		ordered = append(ordered, item)
	}
	state.storeItems(ordered)
}

func (state *sessionState) cacheMutation(id, method string, fields map[string]json.RawMessage) {
	if method != "xz-auth/edit" && method != "xz-auth/delete" {
		return
	}
	for index, item := range state.items {
		var token map[string]json.RawMessage
		var itemID string
		if json.Unmarshal(item, &token) != nil || json.Unmarshal(token["_id"], &itemID) != nil || itemID != id {
			continue
		}
		if method == "xz-auth/delete" {
			state.storeItems(append(state.items[:index:index], state.items[index+1:]...))
			return
		}
		for _, key := range []string{"account", "issuer", "logo_url", "system_match_key"} {
			if value, exists := fields[key]; exists {
				token[key] = value
			}
		}
		updated, err := json.Marshal(token)
		if err == nil {
			state.items[index] = updated
			state.storeItems(state.items)
		}
		return
	}
}

func (state *sessionState) clear() {
	state.session, state.token = "", ""
	state.username, state.password = "", ""
	state.cache, state.items = nil, nil
}
