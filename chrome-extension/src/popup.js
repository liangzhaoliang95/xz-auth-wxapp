/**
 * popup.js - 弹窗主逻辑
 */

let tokens = [];
let editingId = null;
let timerHandle = null;
let longPressTimer = null;
let activeMenuIndex = null;
let modalLogoUrl = '';
let modalLogoUploading = false;
let modalLogoTip = '';
let modalSessionId = 0;

// ---- DOM 引用 ----
const tokenList    = document.getElementById('token-list');
const tokenSection = document.getElementById('token-section');
const authSection  = document.getElementById('auth-section');
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle   = document.getElementById('modal-title');
const inputSecret  = document.getElementById('input-secret');
const inputAccount = document.getElementById('input-account');
const inputIssuer  = document.getElementById('input-issuer');
const errSecret    = document.getElementById('err-secret');
const errAccount   = document.getElementById('err-account');
const btnAdd       = document.getElementById('btn-add');
const btnRefresh   = document.getElementById('btn-refresh');
const btnLogout    = document.getElementById('btn-logout');
const countdownBanner = document.getElementById('countdown-banner');
const countdownSeconds = document.getElementById('countdown-seconds');
const logoPreviewImage = document.getElementById('logo-preview-image');
const logoPreviewPlaceholder = document.getElementById('logo-preview-placeholder');
const logoUploadTip = document.getElementById('logo-upload-tip');
const inputLogoFile = document.getElementById('input-logo-file');
const btnLogoUpload = document.getElementById('btn-logo-upload');
const btnLogoClear = document.getElementById('btn-logo-clear');
const btnModalSave = document.getElementById('btn-modal-save');

// ---- 输入校验 ----
function validateLoginName(v) {
  if (v.length < 6 || v.length > 18) return '用户名须为 6-18 位';
  return '';
}

function validatePassword(v) {
  if (!/[a-zA-Z]/.test(v) || !/[0-9]/.test(v)) return '密码须包含字母和数字';
  if (v.length < 6) return '密码不能少于 6 位';
  return '';
}

// ---- Toast ----
function showToast(msg, duration = 2000) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), duration);
}

// ---- 登录/注册 tabs ----
document.querySelectorAll('.auth-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.auth-form').forEach(f => f.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('form-' + tab.dataset.tab).classList.add('active');
    document.getElementById('auth-error').textContent = '';
  });
});

document.getElementById('btn-login').addEventListener('click', async () => {
  const loginName = document.getElementById('login-name').value.trim();
  const password  = document.getElementById('login-password').value;
  const errEl     = document.getElementById('auth-error');

  if (!loginName || !password) { errEl.textContent = '请输入用户名和密码'; return; }

  errEl.textContent = '';
  try {
    const res = await API.login(loginName, password);
    if (res.code !== 0) { errEl.textContent = res.msg || '用户名或密码错误'; return; }
    showAuthenticatedUI();
    await loadTokens();
    startTimer();
  } catch {
    errEl.textContent = '网络错误，请重试';
  }
});

document.getElementById('btn-register').addEventListener('click', async () => {
  const loginName   = document.getElementById('reg-name').value.trim();
  const password    = document.getElementById('reg-password').value;
  const userName    = document.getElementById('reg-displayname').value.trim();
  const errEl       = document.getElementById('auth-error');

  const nameErr = validateLoginName(loginName);
  if (nameErr) { errEl.textContent = nameErr; return; }
  const pwErr = validatePassword(password);
  if (pwErr) { errEl.textContent = pwErr; return; }

  errEl.textContent = '';
  try {
    const res = await API.register(loginName, password, userName);
    if (res.code !== 0) { errEl.textContent = res.msg || '注册失败'; return; }
    const loginRes = await API.login(loginName, password);
    if (loginRes.code !== 0) { errEl.textContent = '注册成功，请手动登录'; return; }
    showToast('注册成功');
    showAuthenticatedUI();
    await loadTokens();
    startTimer();
  } catch {
    errEl.textContent = '网络错误，请重试';
  }
});

// ---- 退出登录 ----
btnLogout.addEventListener('click', async () => {
  if (!confirm('确定退出登录？')) return;
  await API.clearToken();
  showLoginUI();
});

// ---- UI 状态切换 ----
function showLoginUI() {
  authSection.style.display = 'block';
  tokenSection.style.display = 'none';
  btnAdd.style.display = 'none';
  btnRefresh.style.display = 'none';
  btnLogout.style.display = 'none';
  countdownBanner.style.display = 'none';
  hideTokenMenu();
  if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
}

function showAuthenticatedUI() {
  authSection.style.display = 'none';
  tokenSection.style.display = 'flex';
  btnAdd.style.display = 'inline-flex';
  btnRefresh.style.display = 'inline-flex';
  btnLogout.style.display = 'inline-flex';
  countdownBanner.style.display = 'flex';
}

// ---- 加载 & 渲染 ----
async function loadTokens() {
  try {
    tokens = await API.getAllTokens();
    chrome.storage.local.set({ tokens_cache: tokens });
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, { type: 'TOKENS_UPDATED', tokens }).catch(() => {});
      }
    });
    renderTokens();
  } catch (e) {
    renderEmpty('加载失败，请检查网络');
  }
}

function renderEmpty(tip) {
  tokenList.innerHTML = `
    <div class="empty-tip">
      <div class="empty-icon">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 8.5a4.5 4.5 0 1 0-2.2 4l-5.8 5.8v2.2h2.2v-2.2h2.2v-2.2h2.2l1.4-1.4"/></svg>
      </div>
      <div>${tip || '暂无验证码，点击顶部按钮添加'}</div>
    </div>`;
}

async function renderTokens() {
  if (!tokens.length) { renderEmpty(); return; }

  const elapsed = TOTP.secondsElapsed();
  const remaining = TOTP.INTERVAL - elapsed;
  const expiring = remaining <= 5;
  const codes = await Promise.all(tokens.map(t => TOTP.now(t.secret)));
  const expiredDots = Math.floor(elapsed / 5);
  const dotColors = ['green', 'green', 'green', 'yellow', 'yellow', 'red'];
  const editIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const deleteIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';

  tokenList.innerHTML = tokens.map((t, i) => {
    const code = codes[i] || '------';
    const logoHtml = t.logo_url
      ? `<img class="token-logo" src="${escHtml(t.logo_url)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">`
      : '';
    const initials = (t.issuer || t.account || '?')[0].toUpperCase();
    const title = t.issuer || t.account || '未命名';
    const subtitle = t.account || t.issuer || '';
    const dotsHtml = dotColors.map((color, idx) =>
      `<div class="countdown-dot ${idx >= expiredDots ? `active ${color}` : ''}" data-idx="${idx}"></div>`
    ).join('');
    return `
      <div class="token-item" data-index="${i}">
        ${logoHtml}
        <div class="token-logo-placeholder" style="${t.logo_url ? 'display:none' : ''}">${initials}</div>
        <div class="token-main">
          <div class="token-info">
            <div class="token-title">${escHtml(title)}</div>
            <div class="token-subtitle">${escHtml(subtitle)}</div>
          </div>
          <div class="token-code-area">
            <div class="token-code${expiring ? ' expiring' : ''}" title="点击复制" data-index="${i}">${code}</div>
            <div class="token-code-footer">
              <div class="countdown-dots">${dotsHtml}</div>
              <div class="token-actions-menu${activeMenuIndex === i ? ' show' : ''}">
                <div class="token-actions">
                  <button class="action-btn" title="编辑" aria-label="编辑" data-action="edit" data-index="${i}">${editIcon}</button>
                  <button class="action-btn delete" title="删除" aria-label="删除" data-action="delete" data-index="${i}">${deleteIcon}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>`;
  }).join('');

  tokenList.querySelectorAll('.token-item').forEach((el, idx) => {
    if (activeMenuIndex === idx) el.classList.add('menu-open');
  });
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function updateCountdownBanner() {
  const remaining = TOTP.INTERVAL - TOTP.secondsElapsed();
  countdownSeconds.textContent = String(remaining);
  countdownSeconds.className = remaining <= 5 ? 'red' : remaining <= 15 ? 'yellow' : 'green';
}

function getLogoPlaceholderText() {
  return (inputIssuer.value.trim() || inputAccount.value.trim() || '?')[0].toUpperCase();
}

function renderModalLogo() {
  logoPreviewPlaceholder.textContent = getLogoPlaceholderText();
  logoUploadTip.textContent = modalLogoTip;
  btnLogoUpload.textContent = modalLogoUploading ? '上传中...' : (modalLogoUrl ? '更换图片' : '选择图片');
  btnLogoUpload.disabled = modalLogoUploading;
  btnLogoClear.disabled = modalLogoUploading || !modalLogoUrl;
  btnModalSave.disabled = modalLogoUploading;

  if (modalLogoUrl) {
    logoPreviewImage.src = modalLogoUrl;
    logoPreviewImage.style.display = 'block';
    logoPreviewPlaceholder.style.display = 'none';
  } else {
    logoPreviewImage.removeAttribute('src');
    logoPreviewImage.style.display = 'none';
    logoPreviewPlaceholder.style.display = 'flex';
  }
}

function setModalLogoState({ url = modalLogoUrl, uploading = modalLogoUploading, tip = modalLogoTip } = {}) {
  modalLogoUrl = url;
  modalLogoUploading = uploading;
  modalLogoTip = tip;
  renderModalLogo();
}

// ---- 倒计时刷新 ----
function startTimer() {
  if (timerHandle) clearInterval(timerHandle);
  updateCountdownBanner();
  timerHandle = setInterval(() => {
    updateCountdownBanner();
    if (tokens.length) renderTokens();
  }, 1000);
}

function clearLongPressTimer() {
  if (longPressTimer) {
    clearTimeout(longPressTimer);
    longPressTimer = null;
  }
}

function showTokenMenu(idx) {
  activeMenuIndex = idx;
  renderTokens();
}

function hideTokenMenu() {
  activeMenuIndex = null;
  clearLongPressTimer();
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
  modalSessionId += 1;
  editingId = null;
  modalTitle.textContent = '添加密钥';
  inputSecret.value = '';
  inputSecret.placeholder = '例如：JBSWY3DPEHPK3PXP';
  inputSecret.disabled = false;
  inputAccount.value = '';
  inputIssuer.value = '';
  errSecret.textContent = '';
  errAccount.textContent = '';
  inputLogoFile.value = '';
  setModalLogoState({
    url: '',
    uploading: false,
    tip: '支持上传后替换当前 logo'
  });
  modalOverlay.classList.add('active');
  inputSecret.focus();
}

function openEditModal(idx) {
  modalSessionId += 1;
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
  inputLogoFile.value = '';
  setModalLogoState({
    url: t.logo_url || '',
    uploading: false,
    tip: t.logo_url ? '可重新上传替换当前 logo' : '支持上传后替换当前 logo'
  });
  modalOverlay.classList.add('active');
  inputAccount.focus();
}

function closeModal() {
  modalSessionId += 1;
  inputLogoFile.value = '';
  modalOverlay.classList.remove('active');
}

document.getElementById('btn-modal-cancel').addEventListener('click', closeModal);
modalOverlay.addEventListener('click', e => {
  if (e.target === modalOverlay) closeModal();
});

btnModalSave.addEventListener('click', async () => {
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
  if (modalLogoUploading) { showToast('图片上传中，请稍候'); return; }

  const token = { secret, account, issuer, logo_url: modalLogoUrl };

  try {
    let res;
    if (editingId) {
      const existing = tokens.find(t => t._id === editingId);
      res = await API.editToken({ ...existing, account, issuer, logo_url: modalLogoUrl });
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

btnLogoUpload.addEventListener('click', () => {
  if (modalLogoUploading) return;
  inputLogoFile.value = '';
  inputLogoFile.click();
});

btnLogoClear.addEventListener('click', () => {
  if (modalLogoUploading) return;
  setModalLogoState({
    url: '',
    uploading: false,
    tip: '已移除 logo，保存后生效'
  });
});

inputLogoFile.addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  if (file.type && !file.type.startsWith('image/')) {
    showToast('请选择图片文件');
    inputLogoFile.value = '';
    return;
  }

  setModalLogoState({
    uploading: true,
    tip: '图片上传中...'
  });
  const sessionId = modalSessionId;

  try {
    const res = await API.uploadPic(file);
    if (res.code !== 0 || !res.obj || !res.obj.url) {
      throw new Error(res.msg || 'upload failed');
    }
    if (sessionId !== modalSessionId) return;
    setModalLogoState({
      url: res.obj.url,
      uploading: false,
      tip: '图片已上传，保存后生效'
    });
  } catch {
    if (sessionId !== modalSessionId) return;
    setModalLogoState({
      uploading: false,
      tip: modalLogoUrl ? '上传失败，当前保留已选 logo' : '上传失败，请重试'
    });
    showToast('图片上传失败，请检查网络');
  } finally {
    inputLogoFile.value = '';
  }
});

[inputAccount, inputIssuer].forEach(input => {
  input.addEventListener('input', renderModalLogo);
});

// ---- 按钮绑定 ----
btnAdd.addEventListener('click', openAddModal);
btnRefresh.addEventListener('click', async () => {
  showToast('刷新中...');
  await loadTokens();
});

tokenList.addEventListener('pointerdown', e => {
  const item = e.target.closest('.token-item');
  if (!item || e.target.closest('[data-action]')) return;
  clearLongPressTimer();
  const idx = parseInt(item.dataset.index);
  longPressTimer = setTimeout(() => {
    showTokenMenu(idx);
    longPressTimer = null;
  }, 420);
});

['pointerup', 'pointerleave', 'pointercancel'].forEach(eventName => {
  tokenList.addEventListener(eventName, clearLongPressTimer);
});

tokenList.addEventListener('click', e => {
  const actionEl = e.target.closest('[data-action]');
  if (actionEl) {
    e.stopPropagation();
    const idx = parseInt(actionEl.dataset.index);
    if (actionEl.dataset.action === 'edit') openEditModal(idx);
    if (actionEl.dataset.action === 'delete') deleteToken(idx);
    hideTokenMenu();
    return;
  }

  const codeEl = e.target.closest('.token-code');
  if (codeEl) {
    copyCode(parseInt(codeEl.dataset.index));
    return;
  }

  const item = e.target.closest('.token-item');
  if (item && activeMenuIndex !== parseInt(item.dataset.index)) {
    hideTokenMenu();
    renderTokens();
  }
});

document.addEventListener('click', e => {
  if (!e.target.closest('.token-item')) {
    if (activeMenuIndex !== null) {
      hideTokenMenu();
      renderTokens();
    }
  }
});

// ---- 初始化 ----
(async () => {
  const token = await API.getToken();
  if (token) {
    showAuthenticatedUI();
    await loadTokens();
    startTimer();
  } else {
    showLoginUI();
  }
})();
