/**
 * content.js - 检测 MFA 输入框并注入自动填充按钮
 *
 * 策略：扫描页面上疑似 MFA/OTP 输入框（6位数字）
 * 在其旁边注入一个按钮，点击后从 storage 读取 token 列表，
 * 让用户选择账号，然后自动生成并填入验证码。
 */

const MFA_INPUT_SELECTORS = [
  'input[type="tel"][maxlength="6"]',
  'input[type="number"][maxlength="6"]',
  'input[type="text"][maxlength="6"]',
  'input[autocomplete="one-time-code"]',
  'input[name*="otp"]',
  'input[name*="totp"]',
  'input[name*="mfa"]',
  'input[name*="code"]',
  'input[id*="otp"]',
  'input[id*="totp"]',
  'input[id*="mfa"]',
  'input[placeholder*="验证码"]',
  'input[placeholder*="安全码"]',
  'input[placeholder*="动态码"]',
  'input[placeholder*="code" i]',
  'input[placeholder*="authenticator" i]',
];

const INJECTED_ATTR = 'data-xzauth-injected';
const BUTTON_CLASS = 'xzauth-fill-btn';

// 注入样式（只注入一次）
function injectStyle() {
  if (document.getElementById('xzauth-style')) return;
  const style = document.createElement('style');
  style.id = 'xzauth-style';
  style.textContent = `
    .${BUTTON_CLASS} {
      position: absolute;
      z-index: 9999;
      background: #1a73e8;
      color: #fff;
      border: none;
      border-radius: 6px;
      padding: 4px 10px;
      font-size: 12px;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(0,0,0,0.25);
      white-space: nowrap;
      line-height: 1.4;
      font-family: -apple-system, sans-serif;
    }
    .${BUTTON_CLASS}:hover { background: #1558b0; }

    .xzauth-picker {
      position: fixed;
      z-index: 10000;
      background: #fff;
      border: 1px solid #ddd;
      border-radius: 10px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.18);
      min-width: 200px;
      overflow: hidden;
      font-family: -apple-system, sans-serif;
      display: flex;
      flex-direction: column;
    }
    .xzauth-picker-header {
      padding: 8px 12px;
      font-size: 12px;
      color: #666;
      border-bottom: 1px solid #f0f0f0;
      background: #fafafa;
      flex-shrink: 0;
    }
    .xzauth-picker-body {
      max-height: 264px;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    .xzauth-picker-body::-webkit-scrollbar { width: 4px; }
    .xzauth-picker-body::-webkit-scrollbar-thumb { background: #ccc; border-radius: 2px; }
    .xzauth-picker-body::-webkit-scrollbar-thumb:hover { background: #aaa; }
    .xzauth-picker-item {
      padding: 10px 12px;
      cursor: pointer;
      font-size: 13px;
      color: #333;
      border-bottom: 1px solid #f5f5f5;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .xzauth-picker-item:last-child { border-bottom: none; }
    .xzauth-picker-item:hover { background: #f0f4ff; }
    .xzauth-picker-item .pi-account { font-weight: 500; }
    .xzauth-picker-item .pi-issuer { font-size: 11px; color: #999; }
    .xzauth-picker-empty {
      padding: 16px 12px;
      text-align: center;
      color: #999;
      font-size: 13px;
    }
  `;
  document.head.appendChild(style);
}

// 为单个输入框注入按钮
function injectButton(input) {
  if (input.hasAttribute(INJECTED_ATTR)) return;
  input.setAttribute(INJECTED_ATTR, '1');

  const btn = document.createElement('button');
  btn.className = BUTTON_CLASS;
  btn.textContent = '🔐 填入';
  btn.type = 'button';

  // 定位：跟随输入框，放在右侧；右侧超出视口则放到下方
  function positionButton() {
    const rect = input.getBoundingClientRect();
    const scrollX = window.scrollX || window.pageXOffset;
    const scrollY = window.scrollY || window.pageYOffset;
    const btnW = 68; // 按钮估算宽度
    const spaceRight = window.innerWidth - rect.right;

    if (spaceRight >= btnW + 10) {
      // 右侧有空间
      btn.style.top  = (scrollY + rect.top + (rect.height - 26) / 2) + 'px';
      btn.style.left = (scrollX + rect.right + 6) + 'px';
    } else {
      // 放到输入框正下方
      btn.style.top  = (scrollY + rect.bottom + 4) + 'px';
      btn.style.left = (scrollX + rect.left) + 'px';
    }
  }

  // 挂到 document.body，用 fixed 替代 absolute 避免 transform 基准偏移
  btn.style.position = 'fixed';
  document.body.appendChild(btn);

  // fixed 定位直接用 viewport 坐标，不需要加 scroll
  function positionFixed() {
    const rect = input.getBoundingClientRect();
    const btnW = 68;
    const spaceRight = window.innerWidth - rect.right;
    if (spaceRight >= btnW + 10) {
      btn.style.top  = (rect.top + (rect.height - 26) / 2) + 'px';
      btn.style.left = (rect.right + 6) + 'px';
    } else {
      btn.style.top  = (rect.bottom + 4) + 'px';
      btn.style.left = rect.left + 'px';
    }
  }

  positionFixed();

  let picker = null;

  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    positionFixed();

    // 关闭已有 picker
    if (picker) { picker.remove(); picker = null; return; }

    // 读取 token 列表
    const data = await new Promise(resolve => {
      chrome.storage.local.get(['tokens_cache', 'openId'], resolve);
    });

    // 尝试从缓存读，如果没有缓存则从 background 获取（简化处理）
    let tokens = data.tokens_cache || [];

    picker = buildPicker(tokens, input, btn);
    picker.style.position = 'fixed';
    document.body.appendChild(picker);

    const btnRect = btn.getBoundingClientRect();
    picker.style.top  = (btnRect.bottom + 4) + 'px';
    picker.style.left = btnRect.left + 'px';

    // 点击外部关闭
    setTimeout(() => {
      document.addEventListener('click', closePicker, { once: true });
    }, 0);
  });

  function closePicker() {
    if (picker) { picker.remove(); picker = null; }
  }

  // 输入框变化时重新定位
  const resizeObs = new ResizeObserver(positionFixed);
  resizeObs.observe(input);
  window.addEventListener('resize', positionFixed);
  window.addEventListener('scroll', positionFixed, true);
}

// 构建 token 选择下拉
function buildPicker(tokens, input, btn) {
  const el = document.createElement('div');
  el.className = 'xzauth-picker';

  if (!tokens.length) {
    el.innerHTML = `
      <div class="xzauth-picker-header">🔐 XZ Auth</div>
      <div class="xzauth-picker-empty">暂无密钥，请先在插件中添加</div>`;
    return el;
  }

  let html = '<div class="xzauth-picker-header">选择账号自动填入</div>';
  html += '<div class="xzauth-picker-body">';
  tokens.forEach((t, i) => {
    html += `<div class="xzauth-picker-item" data-index="${i}">
      <span class="pi-account">${escHtml(t.account || t.issuer || 'Unknown')}</span>
      ${t.issuer ? `<span class="pi-issuer">${escHtml(t.issuer)}</span>` : ''}
    </div>`;
  });
  html += '</div>';
  el.innerHTML = html;

  el.querySelectorAll('.xzauth-picker-item').forEach(item => {
    item.addEventListener('click', async (e) => {
      e.stopPropagation();
      const idx = parseInt(item.dataset.index);
      const token = tokens[idx];

      // 通过 background 获取验证码（background 有完整 TOTP 实现）
      const response = await new Promise(resolve => {
        chrome.runtime.sendMessage({ type: 'GET_CODE', secret: token.secret }, resolve);
      });

      const code = response && response.code;
      if (!code) {
        showPageToast('生成验证码失败');
        return;
      }

      fillInput(input, code);
      el.remove();
      showPageToast(`✓ 已填入 ${token.account || token.issuer}`);
    });
  });

  return el;
}

// 填充输入框（触发 React/Vue 等框架的事件）
function fillInput(input, value) {
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, 'value'
  ).set;
  nativeInputValueSetter.call(input, value);

  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.focus();
}

// 页面内 Toast（独立于 popup）
function showPageToast(msg) {
  let t = document.getElementById('xzauth-toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'xzauth-toast';
    t.style.cssText = `
      position:fixed;bottom:24px;left:50%;transform:translateX(-50%);
      background:rgba(0,0,0,0.75);color:#fff;padding:8px 18px;
      border-radius:20px;font-size:13px;z-index:99999;
      font-family:-apple-system,sans-serif;pointer-events:none;`;
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.opacity = '1';
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.style.opacity = '0'; }, 2000);
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// 扫描页面输入框
function scanInputs() {
  for (const sel of MFA_INPUT_SELECTORS) {
    document.querySelectorAll(sel).forEach(input => {
      if (input.offsetParent !== null) { // 可见
        injectButton(input);
      }
    });
  }
}

// 监听 DOM 变化（SPA 动态加载）
function observeDOM() {
  const obs = new MutationObserver(() => scanInputs());
  obs.observe(document.body, { childList: true, subtree: true });
}

// 接收 popup 发来的 token 缓存更新
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'TOKENS_UPDATED') {
    chrome.storage.local.set({ tokens_cache: msg.tokens });
  }
});

injectStyle();
scanInputs();
observeDOM();
