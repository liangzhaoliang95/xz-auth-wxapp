/**
 * 后端 API 封装
 * 基础 URL 与 miniprogram/config.js 保持一致
 */
const API = (() => {
  const BASE_URL = 'https://wx.geekz.cn:81';
  //const BASE_URL = 'http://127.0.0.1';

  function getToken() {
    return new Promise(resolve => {
      chrome.storage.local.get('token', r => resolve(r.token || ''));
    });
  }

  function setToken(token) {
    return chrome.storage.local.remove('tokens_cache').then(() => chrome.storage.local.set({ token }));
  }

  function clearToken() {
    return chrome.storage.local.remove(['token', 'tokens_cache']);
  }

  async function getCachedTokens() {
    const data = await chrome.storage.local.get('tokens_cache');
    return Array.isArray(data.tokens_cache) ? data.tokens_cache : null;
  }

  async function postRequest(path, data, requireAuth) {
    const headers = { 'Content-Type': 'application/json' };
    if (requireAuth) {
      const token = await getToken();
      if (token) headers['token'] = token;
    }
    return fetch(BASE_URL + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(data)
    });
  }

  async function post(path, data, requireAuth = true) {
    const response = await postRequest(path, data, requireAuth);
    return response.json();
  }

  async function uploadPic(file) {
    const headers = {};
    const token = await getToken();
    if (token) headers['token'] = token;

    const formData = new FormData();
    formData.append('image', file);

    const resp = await fetch(BASE_URL + '/mfa/uploadPic', {
      method: 'POST',
      headers,
      body: formData
    });
    return resp.json();
  }

  async function login(loginName, password) {
    const res = await post('/nc/doLogin', { loginName, password }, false);
    if (res.code === 0 && res.obj && res.obj.token) {
      await setToken(res.obj.token);
    }
    return res;
  }

  async function register(loginName, password, userName) {
    return post('/nc/register', { loginName, password, userName }, false);
  }

  async function getAllTokens() {
    const res = await post('/mfa/getAllToken', {});
    if (res.code !== 0 || !Array.isArray(res.obj?.mfaList)) throw new Error(res.msg || '加载密钥失败');
    return res.obj.mfaList;
  }

  async function addToken(token) {
    return post('/mfa/addToken', { mfa: token });
  }

  async function deleteToken(token) {
    return post('/mfa/delToken', { mfa: token });
  }

  async function editToken(token) {
    return post('/mfa/editToken', { mfa: token });
  }

  async function sortTokens(tokenIds) {
    const response = await postRequest('/mfa/sortToken', { tokenIds }, true);
    if (response.status === 404 || response.status === 405) {
      return { code: -1, msg: '当前服务端暂未提供排序接口' };
    }
    if (!response.ok) throw new Error('无法确认排序结果');
    return response.json();
  }

  async function getTokenItem(id) {
    const res = await post('/mfa/getToken', { _id: id });
    if (res.code !== 0) return null;
    return res.obj;
  }

  return { getToken, setToken, clearToken, getCachedTokens, login, register, getAllTokens, addToken, deleteToken, editToken, sortTokens, getTokenItem, uploadPic };
})();
