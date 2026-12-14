package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	dbx "github.com/t8y2/dbx/plugins/sdk/go/dbx-plugin-sdk"
)

func TestOfflineConnectionUsesLastSuccessfulList(t *testing.T) {
	t.Setenv("DBX_PLUGIN_DATA_DIR", t.TempDir())
	var offline atomic.Bool
	var requests atomic.Int64
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, req *http.Request) {
		requests.Add(1)
		if offline.Load() {
			http.Error(writer, "offline", http.StatusServiceUnavailable)
			return
		}
		switch req.URL.Path {
		case "/nc/doLogin":
			_, _ = writer.Write([]byte(`{"code":0,"obj":{"token":"test-session"}}`))
		case "/mfa/getAllToken":
			_, _ = writer.Write([]byte(`{"code":0,"obj":{"mfaList":[{"_id":"000000000000000000000001","secret":"JBSWY3DPEHPK3PXP"}]}}`))
		default:
			http.NotFound(writer, req)
		}
	}))
	defer server.Close()
	newPlugin := func() *plugin {
		return &plugin{origin: server.URL, client: server.Client(), sessions: make(map[string]*sessionState)}
	}
	const connectionID = "mfa-test"
	const username = "demo-user"
	const password = "demo-password"
	connect := func(p *plugin, password string) bool {
		return p.handleConnection("connection/connect", connectionID, username, password).Success
	}
	invoke := func(p *plugin, method string) result {
		t.Helper()
		params, err := json.Marshal(input{ConnectionID: connectionID, Session: p.sessionFor(connectionID).session})
		if err != nil {
			t.Fatal(err)
		}
		value, rpcError := p.Handle(dbx.RequestContext{}, method, params, nil)
		if rpcError != nil {
			t.Fatal(rpcError)
		}
		return value.(result)
	}
	assertCached := func(p *plugin) {
		t.Helper()
		cache := invoke(p, "xz-auth/cache")
		if items, ok := cache.Data.([]json.RawMessage); !ok || len(items) != 1 {
			t.Fatalf("expected the last successful list, got %+v", cache)
		}
	}

	online := newPlugin()
	if !connect(online, password) {
		t.Fatal("first connection failed")
	}
	if response := invoke(online, "xz-auth/list"); response.Error != "" {
		t.Fatal(response.Error)
	}
	initialRequests := requests.Load()
	offline.Store(true)

	reopened := newPlugin()
	if !connect(reopened, password) {
		t.Fatal("cached connection failed to open while offline")
	}
	assertCached(reopened)
	if requests.Load() != initialRequests {
		t.Fatal("opening a cached connection contacted the server")
	}
	if response := invoke(reopened, "xz-auth/list"); response.Error == "" {
		t.Fatal("offline refresh should report failure")
	}
	assertCached(reopened)
	if connect(newPlugin(), "different-password") {
		t.Fatal("changed credentials unlocked the previous cache")
	}
	if response := invoke(reopened, "xz-auth/logout"); response.Error != "" {
		t.Fatal(response.Error)
	}
	if connect(newPlugin(), password) {
		t.Fatal("logout left an accessible offline cache")
	}
}

func TestCacheDistinguishesEmptyListFromMissingCache(t *testing.T) {
	dir := t.TempDir()
	cache, items, err := openTokenCache(dir, "connection", "demo", "password")
	if err != nil || items != nil {
		t.Fatalf("expected a missing cache: %v %v", items, err)
	}
	if err := cache.write([]json.RawMessage{}); err != nil {
		t.Fatal(err)
	}
	_, items, err = openTokenCache(dir, "connection", "demo", "password")
	if err != nil || items == nil || len(items) != 0 {
		t.Fatalf("expected a cached empty list: %v %v", items, err)
	}
}
