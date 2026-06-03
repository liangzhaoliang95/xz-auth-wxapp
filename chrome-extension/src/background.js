// background.js - Service Worker
// 负责接收 content script 的消息并回复当前验证码

// 动态加载 TOTP 相关脚本（Service Worker 不支持 importScripts 异步脚本，直接 import）
// Service Worker 中 importScripts 路径相对于 service_worker 文件所在目录
importScripts('base32.js', 'hmac.js', 'totp.js');


chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'GET_CODE') {
    const secret = msg.secret;
    TOTP.now(secret).then(code => {
      sendResponse({ code });
    });
    return true; // 保持 sendResponse 通道开放（异步）
  }

  if (msg.type === 'GET_ALL_CODES') {
    const secrets = msg.secrets; // [{ secret, id }]
    Promise.all(
      secrets.map(async item => ({
        id: item.id,
        code: await TOTP.now(item.secret)
      }))
    ).then(results => {
      sendResponse({ results });
    });
    return true;
  }
});
