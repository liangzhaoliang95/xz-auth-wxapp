/**
 * 后端 API 封装
 * 基础 URL 与 miniprogram/config.js 保持一致
 */
const API = (() => {
  const BASE_URL = 'https://wx.geekz.cn:81';

  async function post(path, data) {
    const resp = await fetch(BASE_URL + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    return resp.json();
  }

  function getOpenId() {
    return new Promise(resolve => {
      chrome.storage.local.get('openId', r => resolve(r.openId || ''));
    });
  }

  function setOpenId(openId) {
    return new Promise(resolve => {
      chrome.storage.local.set({ openId }, resolve);
    });
  }

  async function getAllTokens() {
    const openId = await getOpenId();
    if (!openId) return [];
    const res = await post('/mfa/getAllToken', { openId });
    if (res.code !== 0) return [];
    return res.obj.mfaList || [];
  }

  async function addToken(token) {
    const openId = await getOpenId();
    return post('/mfa/addToken', { openId, mfa: token });
  }

  async function deleteToken(token) {
    const openId = await getOpenId();
    return post('/mfa/delToken', { openId, mfa: token });
  }

  async function editToken(token) {
    const openId = await getOpenId();
    return post('/mfa/editToken', { openId, mfa: token });
  }

  async function getToken(id) {
    const openId = await getOpenId();
    const res = await post('/mfa/getToken', { openId, _id: id });
    if (res.code !== 0) return null;
    return res.obj;
  }

  return { getOpenId, setOpenId, getAllTokens, addToken, deleteToken, editToken, getToken };
})();
