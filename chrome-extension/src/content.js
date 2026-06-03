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
const SYSTEM_RULE_MATCH_MAP = window.systemRuleMatchMap || {};

// 注入样式（只注入一次）
function injectStyle() {
  if (document.getElementById('xzauth-style')) return;
  const style = document.createElement('style');
  style.id = 'xzauth-style';
  style.textContent = `
    .${BUTTON_CLASS} {
      position: absolute;
      z-index: 9999;
      background: linear-gradient(180deg, #3a3a3a, #2b2b2b);
      color: #f5f5f5;
      border: 1px solid #4a4a4a;
      border-radius: 10px;
      padding: 6px 12px;
      font-size: 12px;
      cursor: pointer;
      box-shadow: 0 10px 24px rgba(0,0,0,0.22);
      white-space: nowrap;
      line-height: 1.4;
      font-family: -apple-system, sans-serif;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background 0.18s ease, border-color 0.18s ease, transform 0.18s ease;
    }
    .${BUTTON_CLASS}:hover {
      background: linear-gradient(180deg, #434343, #323232);
      border-color: #5e5e5e;
      transform: translateY(-1px);
    }
    .${BUTTON_CLASS}:active {
      transform: translateY(0);
    }
    .${BUTTON_CLASS} svg {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .xzauth-picker {
      position: fixed;
      z-index: 10000;
      background: rgba(43, 43, 43, 0.98);
      border: 1px solid #4a4a4a;
      border-radius: 14px;
      box-shadow: 0 18px 42px rgba(0,0,0,0.34);
      min-width: 200px;
      overflow: hidden;
      font-family: -apple-system, sans-serif;
      display: flex;
      flex-direction: column;
      backdrop-filter: blur(12px);
    }
    .xzauth-picker-header {
      padding: 8px 12px;
      font-size: 12px;
      color: #b9b9b9;
      border-bottom: 1px solid #464646;
      background: linear-gradient(180deg, #353535, #2e2e2e);
      flex-shrink: 0;
    }
    .xzauth-picker-body {
      max-height: 264px;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    .xzauth-picker-body::-webkit-scrollbar { width: 4px; }
    .xzauth-picker-body::-webkit-scrollbar-thumb { background: #666; border-radius: 2px; }
    .xzauth-picker-body::-webkit-scrollbar-thumb:hover { background: #7a7a7a; }
    .xzauth-picker-item {
      padding: 10px 12px;
      cursor: pointer;
      font-size: 13px;
      color: #f1f1f1;
      border-bottom: 1px solid #414141;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .xzauth-picker-item:last-child { border-bottom: none; }
    .xzauth-picker-item:hover { background: #363636; }
    .xzauth-picker-item.match-first {
      background: #323842;
    }
    .xzauth-picker-logo,
    .xzauth-picker-logo-placeholder {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      flex-shrink: 0;
    }
    .xzauth-picker-logo {
      object-fit: cover;
      display: block;
      background: #fff;
      border: 1px solid #4f4f4f;
    }
    .xzauth-picker-logo-placeholder {
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #4a4a4a, #2b2b2b);
      color: #d2d2d2;
      font-size: 11px;
      font-weight: 600;
    }
    .xzauth-picker-copy {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1;
    }
    .xzauth-picker-item .pi-account { font-weight: 500; }
    .xzauth-picker-item .pi-issuer { font-size: 11px; color: #9b9b9b; }
    .xzauth-picker-item .pi-match {
      margin-top: 2px;
      font-size: 10px;
      color: #87b5ff;
    }
    .xzauth-picker-empty {
      padding: 16px 12px;
      text-align: center;
      color: #9f9f9f;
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
  btn.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 10V7a5 5 0 0 1 10 0v3"></path>
      <rect x="5" y="10" width="14" height="10" rx="2"></rect>
      <path d="M12 14v2"></path>
    </svg>
    <span>MFA填入</span>
  `;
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
  const hostname = getCurrentHostname();
  const rankedTokens = rankTokensByHostname(tokens, hostname);

  if (!rankedTokens.length) {
    el.innerHTML = `
      <div class="xzauth-picker-header">🔐 XZ Auth</div>
      <div class="xzauth-picker-empty">暂无密钥，请先在插件中添加</div>`;
    return el;
  }

  let html = `<div class="xzauth-picker-header">${hostname ? `XZ-MFA自动填入，已优先显示匹配 ${escHtml(hostname)} 的条目` : '选择账号自动填入'}</div>`;
  html += '<div class="xzauth-picker-body">';
  rankedTokens.forEach((entry, i) => {
    const t = entry.token;
    const logoUrl = getTokenLogoUrl(t);
    const titleText = t.issuer || t.system_match_key || 'Unknown';
    const subtitleText = t.account || '';
    const logoHtml = logoUrl
      ? `<img class="xzauth-picker-logo" src="${escHtml(logoUrl)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">`
      : '';
    const placeholder = `<div class="xzauth-picker-logo-placeholder" style="${logoUrl ? 'display:none' : 'display:flex'}">${escHtml(getTokenInitial(t))}</div>`;
    html += `<div class="xzauth-picker-item${entry.matched ? ' match-first' : ''}" data-index="${i}">
      ${logoHtml}
      ${placeholder}
      <div class="xzauth-picker-copy">
        <span class="pi-account">${escHtml(titleText)}</span>
        ${subtitleText ? `<span class="pi-issuer">${escHtml(subtitleText)}</span>` : ''}
        ${entry.matched ? '<span class="pi-match">当前域名匹配</span>' : ''}
      </div>
    </div>`;
  });
  html += '</div>';
  el.innerHTML = html;

  el.querySelectorAll('.xzauth-picker-item').forEach(item => {
    item.addEventListener('click', async (e) => {
      e.stopPropagation();
      const idx = parseInt(item.dataset.index);
      const token = rankedTokens[idx].token;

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

function getCurrentHostname() {
  try {
    return (window.location && window.location.hostname ? window.location.hostname : '').toLowerCase();
  } catch {
    return '';
  }
}

function normalizeKeywords(match) {
  if (!Array.isArray(match)) return [];
  return match.flatMap(item => String(item || '').split(','))
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);
}

function resolveTokenRule(token) {
  if (!token) return null;
  if (token.system_match_key && SYSTEM_RULE_MATCH_MAP[token.system_match_key]) {
    return SYSTEM_RULE_MATCH_MAP[token.system_match_key];
  }

  const haystack = `${token.issuer || ''} ${token.account || ''}`.toLowerCase();
  if (!haystack.trim()) return null;

  for (const [key, rule] of Object.entries(SYSTEM_RULE_MATCH_MAP)) {
    const candidates = [
      key.toLowerCase(),
      String(rule.name || '').toLowerCase(),
      ...normalizeKeywords(rule.match)
    ].filter(Boolean);
    if (candidates.some(candidate => haystack.includes(candidate))) {
      return rule;
    }
  }

  return null;
}

function getTokenMatchKeywords(token) {
  const rule = resolveTokenRule(token);
  return rule ? normalizeKeywords(rule.match) : [];
}

function rankTokensByHostname(tokens, hostname) {
  return (tokens || []).map((token, index) => {
    const matched = hostname
      ? getTokenMatchKeywords(token).some(keyword => hostname.includes(keyword))
      : false;
    return { token, index, matched };
  }).sort((a, b) => {
    if (a.matched !== b.matched) return a.matched ? -1 : 1;
    return a.index - b.index;
  });
}

function getTokenLogoUrl(token) {
  return token && token.logo_url ? token.logo_url : '';
}

function getTokenInitial(token) {
  const text = token && (token.issuer || token.account || token.system_match_key || '?');
  return String(text).charAt(0).toUpperCase();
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
