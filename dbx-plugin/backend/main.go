package main

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"image/png"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	dbx "github.com/t8y2/dbx/plugins/sdk/go/dbx-plugin-sdk"
)

const (
	apiOrigin          = "https://wx.geekz.cn:81"
	sortPath           = "/mfa/sortToken"
	maxLogoUploadBytes = 512 << 10
	maxLogoEdge        = 256
)

type plugin struct {
	origin     string
	client     *http.Client
	logoClient *http.Client
	mu         sync.Mutex
	sessions   map[string]*sessionState
}

type sessionState struct {
	mu       sync.Mutex
	session  string
	token    string
	username string
	password string
	cache    *tokenCache
	items    []json.RawMessage
}

type input struct {
	ConnectionID string                     `json:"connectionId"`
	Session      string                     `json:"session"`
	LogoURL      string                     `json:"logoUrl"`
	LogoBase64   string                     `json:"logoBase64"`
	MFA          map[string]json.RawMessage `json:"mfa"`
	TokenIDs     []string                   `json:"tokenIds"`
	Connection   struct {
		ID       string `json:"id"`
		Username string `json:"username"`
		Password string `json:"password"`
	} `json:"connection"`
}

type result struct {
	Data      any    `json:"data,omitempty"`
	Error     string `json:"error,omitempty"`
	Expired   bool   `json:"expired,omitempty"`
	Uncertain bool   `json:"uncertain,omitempty"`
}

type upstreamResponse struct {
	Code *int            `json:"code"`
	Obj  json.RawMessage `json:"obj"`
}

var (
	errExpired         = errors.New("session expired")
	errSortUnavailable = errors.New("sort endpoint unavailable")
)

func (p *plugin) sessionFor(connectionID string) *sessionState {
	p.mu.Lock()
	defer p.mu.Unlock()
	state := p.sessions[connectionID]
	if state == nil {
		state = &sessionState{}
		p.sessions[connectionID] = state
	}
	return state
}

func (p *plugin) Handle(_ dbx.RequestContext, method string, raw json.RawMessage, _ *dbx.Emitter) (any, *dbx.PluginError) {
	var in input
	if err := json.Unmarshal(raw, &in); err != nil {
		return nil, dbx.NewError(-32602, "请求参数无效")
	}
	switch method {
	case "connection/test", "connection/connect", "connection/disconnect":
		return p.handleConnection(method, in.Connection.ID, in.Connection.Username, in.Connection.Password), nil
	case "xz-auth/status", "xz-auth/logout", "xz-auth/cache", "xz-auth/list", "xz-auth/add", "xz-auth/edit", "xz-auth/delete", "xz-auth/logo", "xz-auth/upload-logo", "xz-auth/sort":
		if in.ConnectionID == "" {
			return result{Error: "请从 DBX 连接树打开已保存的 MFA 连接"}, nil
		}
	default:
		return nil, dbx.MethodNotFound(method)
	}
	state := p.sessionFor(in.ConnectionID)
	state.mu.Lock()
	if method == "xz-auth/logo" {
		valid := state.session != "" && in.Session == state.session
		state.mu.Unlock()
		if !valid {
			return result{Expired: true}, nil
		}
		return p.loadLogo(in.LogoURL), nil
	}
	defer state.mu.Unlock()

	if method == "xz-auth/status" {
		return result{Data: state.session}, nil
	}
	if state.session == "" || in.Session != state.session {
		return result{Expired: true}, nil
	}

	switch method {
	case "xz-auth/logout":
		if state.cache != nil {
			if err := os.Remove(state.cache.path); err != nil && !errors.Is(err, os.ErrNotExist) {
				return result{Error: "无法清除本地缓存，请重试"}, nil
			}
		}
		state.clear()
		return result{}, nil
	case "xz-auth/cache":
		return result{Data: state.items}, nil
	case "xz-auth/upload-logo":
		return p.uploadLogo(state, in.LogoBase64), nil
	case "xz-auth/sort":
		if in.TokenIDs == nil {
			return result{Error: "缺少密钥顺序"}, nil
		}
		response := p.call(state, sortPath, map[string][]string{"tokenIds": in.TokenIDs}, "排序保存失败，请刷新后重试")
		if response.Error == "" {
			state.cacheOrder(in.TokenIDs)
		}
		return response, nil
	case "xz-auth/list":
		response := p.call(state, "/mfa/getAllToken", struct{}{}, "无法读取 MFA 密钥")
		if response.Error != "" || response.Expired {
			return response, nil
		}
		var list *struct {
			Items []json.RawMessage `json:"mfaList"`
		}
		if err := json.Unmarshal(response.Data.(json.RawMessage), &list); err != nil || list == nil {
			return result{Error: "服务端返回的密钥列表无效"}, nil
		}
		if list.Items == nil {
			return result{Error: "服务端返回的密钥列表无效"}, nil
		}
		for _, item := range list.Items {
			var owner struct {
				OpenID *string `json:"openId"`
			}
			if json.Unmarshal(item, &owner) == nil && owner.OpenID != nil && *owner.OpenID == "" {
				return result{Error: "服务返回了未关联账号的密钥，请用已关联小程序的账号登录"}, nil
			}
		}
		state.storeItems(list.Items)
		return result{Data: list.Items}, nil
	default:
		return p.mutate(state, method, in.MFA), nil
	}
}

func (p *plugin) uploadLogo(state *sessionState, encoded string) result {
	if len(encoded) > base64.StdEncoding.EncodedLen(maxLogoUploadBytes) {
		return result{Error: "Logo 图片过大，请更换图片"}
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) > maxLogoUploadBytes {
		return result{Error: "Logo 图片数据无效，请重新选择图片"}
	}
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width > maxLogoEdge || config.Height > maxLogoEdge {
		return result{Error: "Logo 图片无效，请重新选择图片"}
	}

	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreatePart(textproto.MIMEHeader{
		"Content-Disposition": {`form-data; name="image"; filename="logo.png"`},
		"Content-Type":        {"image/png"},
	})
	if err != nil {
		return result{Error: "无法准备 Logo 图片"}
	}
	if _, err := part.Write(data); err != nil {
		return result{Error: "无法准备 Logo 图片"}
	}
	if err := form.Close(); err != nil {
		return result{Error: "无法准备 Logo 图片"}
	}

	response, err := p.authenticatedRequest(state, func(token string) (upstreamResponse, error) {
		return p.postBody("/mfa/uploadPic", bytes.NewReader(body.Bytes()), form.FormDataContentType(), token)
	})
	if err != nil || *response.Code != 0 {
		return result{Error: "Logo 上传失败，请稍后重试"}
	}
	var uploaded struct {
		URL string `json:"url"`
	}
	if json.Unmarshal(response.Obj, &uploaded) != nil || !validUploadedLogoURL(uploaded.URL) {
		return result{Error: "图片服务返回的 Logo 地址无效"}
	}
	return result{Data: uploaded.URL}
}

func validUploadedLogoURL(rawURL string) bool {
	target, err := url.Parse(rawURL)
	return err == nil && target.Scheme == "https" && target.Host == "oss.geekz.cn:81" &&
		target.User == nil && strings.HasPrefix(target.Path, "/pic/")
}

type connectionResult struct {
	Success bool   `json:"success"`
	Message string `json:"message,omitempty"`
}

func (p *plugin) handleConnection(method, id, username, password string) connectionResult {
	if id == "" {
		return connectionResult{Message: "缺少连接 ID"}
	}
	switch method {
	case "connection/test":
		_, response := p.authenticate(username, password)
		if response.Error != "" {
			return connectionResult{Message: response.Error}
		}
		return connectionResult{Success: true, Message: "XZ Auth 登录成功"}
	case "connection/connect":
		state := p.sessionFor(id)
		state.mu.Lock()
		defer state.mu.Unlock()
		state.clear()
		response := p.connect(state, id, strings.TrimSpace(username), password)
		if response.Error != "" {
			return connectionResult{Message: response.Error}
		}
	case "connection/disconnect":
		state := p.sessionFor(id)
		state.mu.Lock()
		state.clear()
		state.mu.Unlock()
	}
	return connectionResult{Success: true}
}

func (p *plugin) authenticate(username, password string) (string, result) {
	username = strings.TrimSpace(username)
	if username == "" || password == "" {
		return "", result{Error: "请在连接信息里填写 XZ Auth 用户名和密码"}
	}
	response, err := p.post("/nc/doLogin", map[string]string{
		"loginName": username, "password": password,
	}, "")
	if err != nil {
		return "", result{Error: "无法连接 XZ Auth 登录服务，请检查网络后重试"}
	}
	if *response.Code != 0 {
		return "", result{Error: "XZ Auth 登录失败，请检查用户名和密码"}
	}
	var data struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(response.Obj, &data); err != nil || data.Token == "" {
		return "", result{Error: "服务端未返回登录凭据"}
	}
	return data.Token, result{}
}

func (p *plugin) connect(state *sessionState, connectionID, username, password string) result {
	if username == "" || password == "" {
		return result{Error: "请在连接信息里填写 XZ Auth 用户名和密码"}
	}
	cache, items, err := openTokenCache(os.Getenv("DBX_PLUGIN_DATA_DIR"), connectionID, username, password)
	if err != nil {
		log.Printf("cannot open MFA cache: %v", err)
	}
	var token string
	if items == nil {
		var response result
		token, response = p.authenticate(username, password)
		if response.Error != "" {
			return response
		}
	}
	var id [16]byte
	if _, err := rand.Read(id[:]); err != nil {
		return result{Error: "无法建立登录会话"}
	}
	state.session, state.token = hex.EncodeToString(id[:]), token
	state.username, state.password = username, password
	state.cache, state.items = cache, items
	return result{Data: state.session}
}

func (p *plugin) mutate(state *sessionState, method string, mfa map[string]json.RawMessage) result {
	var id, account, secret string
	_ = json.Unmarshal(mfa["_id"], &id)
	_ = json.Unmarshal(mfa["account"], &account)
	_ = json.Unmarshal(mfa["secret"], &secret)
	if method != "xz-auth/add" && id == "" {
		return result{Error: "这条密钥缺少记录 ID，请刷新列表"}
	}
	if method != "xz-auth/delete" && strings.TrimSpace(account) == "" {
		return result{Error: "请输入账号"}
	}
	if method == "xz-auth/add" && strings.TrimSpace(secret) == "" {
		return result{Error: "请输入账号和密钥"}
	}

	route, failure := "/mfa/addToken", "添加密钥失败"
	switch method {
	case "xz-auth/edit":
		route, failure = "/mfa/editToken", "保存密钥失败"
		delete(mfa, "secret")
	case "xz-auth/delete":
		route, failure = "/mfa/delToken", "删除密钥失败"
		mfa = map[string]json.RawMessage{"_id": mfa["_id"]}
	}
	response := p.call(state, route, map[string]any{"mfa": mfa}, failure)
	if response.Error == "" && id != "" {
		state.cacheMutation(id, method, mfa)
	}
	response.Data = nil
	return response
}

type authenticationError struct{ error }

func (p *plugin) authenticatedRequest(state *sessionState, send func(string) (upstreamResponse, error)) (upstreamResponse, error) {
	for attempt := 0; attempt < 2; attempt++ {
		if state.token == "" {
			token, response := p.authenticate(state.username, state.password)
			if response.Error != "" {
				return upstreamResponse{}, authenticationError{errors.New(response.Error)}
			}
			state.token = token
		}
		response, err := send(state.token)
		if !errors.Is(err, errExpired) {
			return response, err
		}
		state.token = ""
	}
	return upstreamResponse{}, authenticationError{errors.New("登录状态已失效，请检查连接凭据")}
}

func (p *plugin) call(state *sessionState, path string, body any, failure string) result {
	response, err := p.authenticatedRequest(state, func(token string) (upstreamResponse, error) {
		return p.post(path, body, token)
	})
	var authError authenticationError
	switch {
	case errors.As(err, &authError):
		return result{Error: authError.Error()}
	case errors.Is(err, errSortUnavailable):
		return result{Error: "当前服务端未提供排序接口，请更新服务端后重试"}
	case err != nil:
		return result{Error: "无法连接 MFA 服务或读取响应，请稍后重试", Uncertain: true}
	case *response.Code != 0:
		return result{Error: failure}
	default:
		return result{Data: response.Obj}
	}
}

func (p *plugin) post(path string, body any, token string) (upstreamResponse, error) {
	data, err := json.Marshal(body)
	if err != nil {
		return upstreamResponse{}, err
	}
	return p.postBody(path, bytes.NewReader(data), "application/json", token)
}

func (p *plugin) postBody(path string, body io.Reader, contentType, token string) (upstreamResponse, error) {
	var response upstreamResponse
	req, err := http.NewRequest(http.MethodPost, p.origin+path, body)
	if err != nil {
		return response, err
	}
	req.Header.Set("Content-Type", contentType)
	if token != "" {
		req.Header.Set("token", token)
	}
	res, err := p.client.Do(req)
	if err != nil {
		return response, err
	}
	defer res.Body.Close()
	if token != "" && res.StatusCode == http.StatusUnauthorized {
		return response, errExpired
	}
	if path == sortPath && (res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusMethodNotAllowed) {
		return response, errSortUnavailable
	}
	const maxResponseSize = 8 << 20
	data, err := io.ReadAll(io.LimitReader(res.Body, maxResponseSize+1))
	if err != nil {
		return response, err
	}
	if len(data) > maxResponseSize || json.Unmarshal(data, &response) != nil || response.Code == nil {
		return response, errors.New("invalid API response")
	}
	if token != "" && *response.Code == 2 {
		return response, errExpired
	}
	if res.StatusCode < 200 || (res.StatusCode >= 300 && *response.Code == 0) {
		return response, errors.New("unexpected HTTP status")
	}
	return response, nil
}

func main() {
	client := &http.Client{
		Timeout: 12 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	metadata := dbx.Metadata{ID: "io.github.liangzhaoliang95.xz-auth", Version: "0.1.14"}
	if err := dbx.NewServer(metadata, &plugin{
		origin: apiOrigin, client: client, logoClient: newLogoClient(), sessions: make(map[string]*sessionState),
	}).Serve(); err != nil {
		log.Fatal(err)
	}
}
