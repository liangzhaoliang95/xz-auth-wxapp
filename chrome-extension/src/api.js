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
    return new Promise(resolve => {
      chrome.storage.local.set({ token }, resolve);
    });
  }

  function clearToken() {
    return new Promise(resolve => {
      chrome.storage.local.remove('token', resolve);
    });
  }

  async function post(path, data, requireAuth = true) {
    const headers = { 'Content-Type': 'application/json' };
    if (requireAuth) {
      const token = await getToken();
      if (token) headers['token'] = token;
    }
    const resp = await fetch(BASE_URL + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(data)
    });
    return resp.json();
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
    if (res.code !== 0) return [];
    return res.obj.mfaList || [];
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

  async function getTokenItem(id) {
    const res = await post('/mfa/getToken', { _id: id });
    if (res.code !== 0) return null;
    return res.obj;
  }

  return { getToken, setToken, clearToken, login, register, getAllTokens, addToken, deleteToken, editToken, getTokenItem, uploadPic };
})();
