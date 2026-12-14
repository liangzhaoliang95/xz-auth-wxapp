const http = require('node:http');
const https = require('node:https');

const BASE_URL = 'https://wx.geekz.cn:81';
const TOKEN_KEY = 'xz-mfa-token';
const CACHE_KEY = 'xz-mfa-tokens-cache';
const REQUEST_TIMEOUT = 15000;

function getToken() {
  return utools.dbCryptoStorage.getItem(TOKEN_KEY) || '';
}

function setToken(token) {
  utools.dbCryptoStorage.removeItem(CACHE_KEY);
  utools.dbCryptoStorage.setItem(TOKEN_KEY, token);
}

function clearToken() {
  utools.dbCryptoStorage.removeItem(TOKEN_KEY);
  utools.dbCryptoStorage.removeItem(CACHE_KEY);
}

function getCachedTokens() {
  if (!getToken()) return null;
  try {
    const tokens = JSON.parse(utools.dbCryptoStorage.getItem(CACHE_KEY) || 'null');
    return Array.isArray(tokens) ? tokens : null;
  } catch {
    return null;
  }
}

function saveCachedTokens(tokens) {
  if (!getToken()) return;
  utools.dbCryptoStorage.setItem(CACHE_KEY, JSON.stringify(tokens));
}

function request(path, { body, headers = {}, method = 'POST' } = {}) {
  const url = new URL(path, BASE_URL);
  const transport = url.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    // uTools' bundled Node treats a URL object as request options and then
    // interprets the real options object as the response listener.
    const req = transport.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method,
      headers,
      timeout: REQUEST_TIMEOUT
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data;
        try {
          data = text ? JSON.parse(text) : {};
        } catch {
          reject(new Error(`服务响应格式异常（HTTP ${response.statusCode}）`));
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(data.msg || `请求失败（HTTP ${response.statusCode}）`));
          return;
        }
        resolve(data);
      });
      response.on('error', error => reject(new Error(error.message || '读取响应失败')));
    });

    req.on('timeout', () => req.destroy(new Error('请求超时，请检查网络')));
    req.on('error', error => reject(new Error(error.message || '网络请求失败')));
    if (body) req.write(body);
    req.end();
  });
}

async function post(path, data, requireAuth = true) {
  const body = Buffer.from(JSON.stringify(data));
  const headers = {
    'Content-Type': 'application/json',
    'Content-Length': body.length
  };
  if (requireAuth) {
    const token = getToken();
    if (!token) throw new Error('登录状态已失效，请重新登录');
    headers.token = token;
  }
  return request(path, { body, headers });
}

async function login(loginName, password) {
  const result = await post('/nc/doLogin', { loginName, password }, false);
  if (result.code === 0 && result.obj && result.obj.token) setToken(result.obj.token);
  return result;
}

async function register(loginName, password, userName) {
  return post('/nc/register', { loginName, password, userName }, false);
}

async function getAllTokens() {
  const session = getToken();
  const result = await post('/mfa/getAllToken', {});
  if (result.code !== 0 || !Array.isArray(result.obj?.mfaList)) throw new Error(result.msg || '获取 MFA 列表失败');
  if (session === getToken()) saveCachedTokens(result.obj.mfaList);
  return result.obj.mfaList;
}

function uploadPic(file) {
  if (!file || !file.buffer || !file.name) throw new Error('请选择图片文件');
  const fileBuffer = Buffer.from(file.buffer);
  if (fileBuffer.length > 5 * 1024 * 1024) throw new Error('图片不能超过 5MB');

  const boundary = `----XzMfa${Date.now().toString(16)}`;
  const safeName = String(file.name).replace(/[\r\n"]/g, '_');
  const safeType = /^image\/[\w.+-]+$/.test(file.type || '') ? file.type : 'application/octet-stream';
  const prefix = Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="image"; filename="${safeName}"\r\n` +
    `Content-Type: ${safeType}\r\n\r\n`
  );
  const suffix = Buffer.from(`\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([prefix, fileBuffer, suffix]);
  const token = getToken();
  if (!token) throw new Error('登录状态已失效，请重新登录');

  return request('/mfa/uploadPic', {
    body,
    headers: {
      token,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': body.length
    }
  });
}

window.xzMfa = Object.freeze({
  hasToken: () => Boolean(getToken()),
  login,
  register,
  logout: clearToken,
  getCachedTokens,
  saveCachedTokens,
  getAllTokens,
  addToken: token => post('/mfa/addToken', { mfa: token }),
  editToken: token => post('/mfa/editToken', { mfa: token }),
  deleteToken: token => post('/mfa/delToken', { mfa: token }),
  uploadPic,
  copyText: text => utools.copyText(String(text))
});
