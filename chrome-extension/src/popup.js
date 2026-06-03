/**
 * popup.js - 弹窗主逻辑
 */

let tokens = [];
let editingId = null; // null = 新增，非 null = 编辑
let timerHandle = null;

// ---- DOM 引用 ----
const tokenList    = document.getElementById('token-list');
const openidSection = document.getElementById('openid-section');
const openidInput  = document.getElementById('openid-input');
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle   = document.getElementById('modal-title');
const inputSecret  = document.getElementById('input-secret');
const inputAccount = document.getElementById('input-account');
const inputIssuer  = document.getElementById('input-issuer');
const errSecret    = document.getElementById('err-secret');
const errAccount   = document.getElementById('err-account');

// ---- Toast ----
function showToast(msg, duration = 2000) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), duration);
}

// ---- OpenID ----
document.getElementById('btn-toggle-openid').addEventListener('click', () => {
  const visible = openidSection.style.display !== 'none';
  openidSection.style.display = visible ? 'none' : 'block';
  if (!visible) {
    API.getOpenId().then(id => { openidInput.value = id || ''; });
  }
});

document.getElementById('btn-save-openid').addEventListener('click', async () => {
  const val = openidInput.value.trim();
  if (!val) { showToast('请输入 OpenID'); return; }
  await API.setOpenId(val);
  openidSection.style.display = 'none';
  showToast('OpenID 已保存');
  loadTokens();
});

// ---- 加载 & 渲染 ----
async function loadTokens() {
  try {
    const openId = await API.getOpenId();
    if (!openId) {
      // 没有 openId，展示引导
      renderEmpty('请先点击右上角 ⚙️ 配置 OpenID');
      return;
    }
    tokens = await API.getAllTokens();
    // 同步 token 缓存给 content script（供页面内填充按钮使用）
    chrome.storage.local.set({ tokens_cache: tokens });
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, { type: 'TOKENS_UPDATED', tokens }).catch(() => {});
      }
    });
    renderTokens();
  } catch (e) {
    renderEmpty('加载失败，请检查网络或 OpenID');
  }
}

function renderEmpty(tip) {
  tokenList.innerHTML = `
    <div class="empty-tip">
      <div class="empty-icon">🔑</div>
      <div>${tip || '暂无验证码，点击下方按钮添加'}</div>
    </div>`;
}

async function renderTokens() {
  if (!tokens.length) { renderEmpty(); return; }

  const elapsed = TOTP.secondsElapsed();
  const remaining = TOTP.INTERVAL - elapsed;
  const pct = (remaining / TOTP.INTERVAL) * 100;
  const expiring = remaining <= 5;

  // 并行生成所有验证码
  const codes = await Promise.all(tokens.map(t => TOTP.now(t.secret)));

  tokenList.innerHTML = tokens.map((t, i) => {
    const code = codes[i] || '------';
    const logoHtml = t.logo_url
      ? `<img class="token-logo" src="${escHtml(t.logo_url)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">`
      : '';
    const initials = (t.issuer || t.account || '?')[0].toUpperCase();
    return `
      <div class="token-item" data-index="${i}">
        ${logoHtml}
        <div class="token-logo-placeholder" style="${t.logo_url ? 'display:none' : ''}">${initials}</div>
        <div class="token-info">
          <div class="token-issuer">${escHtml(t.issuer || '')}</div>
          <div class="token-account">${escHtml(t.account || '')}</div>
        </div>
        <div class="token-code-area">
          <div class="token-code${expiring ? ' expiring' : ''}" title="点击复制" data-index="${i}">${code}</div>
          <div class="countdown-bar">
            <div class="countdown-fill${expiring ? ' expiring' : ''}" style="width:${pct}%"></div>
          </div>
        </div>
        <div class="token-actions">
          <button class="action-btn" title="编辑" data-action="edit" data-index="${i}">✏️</button>
          <button class="action-btn delete" title="删除" data-action="delete" data-index="${i}">🗑️</button>
        </div>
      </div>`;
  }).join('');

  // 绑定点击事件
  tokenList.querySelectorAll('.token-code').forEach(el => {
    el.addEventListener('click', () => copyCode(parseInt(el.dataset.index)));
  });
  tokenList.querySelectorAll('[data-action]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation();
      const idx = parseInt(el.dataset.index);
      if (el.dataset.action === 'edit') openEditModal(idx);
      if (el.dataset.action === 'delete') deleteToken(idx);
    });
  });
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ---- 倒计时刷新 ----
function startTimer() {
  if (timerHandle) clearInterval(timerHandle);
  timerHandle = setInterval(() => {
    if (tokens.length) renderTokens();
    // 每整步更新 codes
  }, 1000);
}

// ---- 复制验证码 ----
async function copyCode(idx) {
  const token = tokens[idx];
  if (!token) return;
  const code = await TOTP.now(token.secret);
  if (!code) { showToast('生成验证码失败'); return; }
  try {
    await navigator.clipboard.writeText(code);
    showToast('已复制：' + code);
  } catch {
    // clipboard API 可能在 popup 中受限，回退
    const ta = document.createElement('textarea');
    ta.value = code;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast('已复制：' + code);
  }
}

// ---- 删除 ----
async function deleteToken(idx) {
  const token = tokens[idx];
  if (!confirm(`确定删除「${token.account}」?`)) return;
  try {
    const res = await API.deleteToken(token);
    if (res.code !== 0) { showToast('删除失败'); return; }
    tokens.splice(idx, 1);
    renderTokens();
    showToast('已删除');
  } catch {
    showToast('删除失败，请检查网络');
  }
}

// ---- 模态框 ----
function openAddModal() {
  editingId = null;
  modalTitle.textContent = '添加密钥';
  inputSecret.value = '';
  inputSecret.placeholder = '例如：JBSWY3DPEHPK3PXP';
  inputSecret.disabled = false;
  inputAccount.value = '';
  inputIssuer.value = '';
  errSecret.textContent = '';
  errAccount.textContent = '';
  modalOverlay.classList.add('active');
  inputSecret.focus();
}

function openEditModal(idx) {
  const t = tokens[idx];
  editingId = t._id;
  modalTitle.textContent = '编辑密钥';
  inputSecret.value = '';
  inputAccount.value = t.account;
  inputIssuer.value = t.issuer || '';
  inputSecret.disabled = true;
  inputSecret.placeholder = '（保持不变）';
  errSecret.textContent = '';
  errAccount.textContent = '';
  modalOverlay.classList.add('active');
  inputAccount.focus();
}

function closeModal() {
  modalOverlay.classList.remove('active');
}

document.getElementById('btn-modal-cancel').addEventListener('click', closeModal);
modalOverlay.addEventListener('click', e => {
  if (e.target === modalOverlay) closeModal();
});

document.getElementById('btn-modal-save').addEventListener('click', async () => {
  const secret  = inputSecret.value.trim().toUpperCase();
  const account = inputAccount.value.trim();
  const issuer  = inputIssuer.value.trim();

  errSecret.textContent = '';
  errAccount.textContent = '';

  let valid = true;
  if (!editingId) {
    if (!secret) { errSecret.textContent = '请输入 Secret'; valid = false; }
    else if (!TOTP.isValidSecret(secret)) { errSecret.textContent = 'Secret 包含非法字符（不能含 0/1/8/9）'; valid = false; }
  }
  if (!account) { errAccount.textContent = '请输入账号'; valid = false; }
  if (!valid) return;

  const token = { secret, account, issuer, logo_url: '' };

  try {
    let res;
    if (editingId) {
      const existing = tokens.find(t => t._id === editingId);
      res = await API.editToken({ ...existing, account, issuer });
    } else {
      res = await API.addToken(token);
    }
    if (res.code !== 0) { showToast('保存失败'); return; }
    closeModal();
    showToast('保存成功');
    await loadTokens();
  } catch {
    showToast('保存失败，请检查网络');
  }
});

// ---- 按钮绑定 ----
document.getElementById('btn-add').addEventListener('click', openAddModal);
document.getElementById('btn-refresh').addEventListener('click', async () => {
  // 清除缓存，重新拉取
  showToast('刷新中...');
  await loadTokens();
});

// ---- 初始化 ----
(async () => {
  await loadTokens();
  startTimer();
  // 检查是否已有 openId，没有则自动展开配置区
  const openId = await API.getOpenId();
  if (!openId) {
    openidSection.style.display = 'block';
  }
})();
