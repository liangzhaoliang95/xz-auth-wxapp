/**
 * popup.js - 弹窗主逻辑
 */

let tokens = [];
let editingId = null;
let timerHandle = null;
let longPressTimer = null;
let activeMenuIndex = null;
let modalLogoUrl = '';
let modalLogoPreviewUrl = '';
let modalLogoUploading = false;
let modalLogoTip = '';
let modalLogoSource = 'none';
let modalSessionId = 0;
let currentPresetKey = '';
let presetDropdownOpen = false;

const presetEntries = normalizePresetEntries(window.systemRuleMatchMap || {});

// ---- DOM 引用 ----
const tokenList = document.getElementById('token-list');
const tokenSection = document.getElementById('token-section');
const authSection = document.getElementById('auth-section');
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle = document.getElementById('modal-title');
const btnPresetSelect = document.getElementById('btn-preset-select');
const presetSelectLogo = document.getElementById('preset-select-logo');
const presetSelectPlaceholder = document.getElementById('preset-select-placeholder');
const presetSelectText = document.getElementById('preset-select-text');
const presetDropdown = document.getElementById('preset-dropdown');
const inputSecret = document.getElementById('input-secret');
const inputAccount = document.getElementById('input-account');
const inputIssuer = document.getElementById('input-issuer');
const errSecret = document.getElementById('err-secret');
const errAccount = document.getElementById('err-account');
const btnAdd = document.getElementById('btn-add');
const btnRefresh = document.getElementById('btn-refresh');
const btnLogout = document.getElementById('btn-logout');
const btnPresetClear = document.getElementById('btn-preset-clear');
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

// ---- 预设 ----
function normalizePresetEntries(ruleMap) {
  return Object.entries(ruleMap).map(([key, rule]) => {
    const match = normalizeMatchKeywords(rule.match);
    return {
      key,
      name: rule.name || key,
      match,
      logoUrl: resolvePresetLogoUrl(rule.logo || '')
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

function normalizeMatchKeywords(match) {
  if (!Array.isArray(match)) return [];
  return match.flatMap(item => String(item || '').split(','))
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);
}

function resolvePresetLogoUrl(logo) {
  if (!logo) return '';
  if (/^(https?:)?\/\//.test(logo) || logo.startsWith('data:')) return logo;
  return chrome.runtime.getURL(logo.replace(/^\.?\//, ''));
}

function getPresetByKey(key) {
  if (!key) return null;
  return presetEntries.find(item => item.key === key) || null;
}

function getVisiblePresets() {
  return presetEntries;
}

function getPresetInitial(preset) {
  return (preset && (preset.name || preset.key) ? (preset.name || preset.key)[0] : '?').toUpperCase();
}

function renderPresetOptions() {
  const visiblePresets = getVisiblePresets();
  presetDropdown.innerHTML = visiblePresets.map(item => {
    const activeClass = item.key === currentPresetKey ? ' active' : '';
    const logoHtml = item.logoUrl
      ? `<img class="preset-option-logo" src="${escHtml(item.logoUrl)}" alt="" />`
      : `<div class="preset-select-placeholder">${escHtml(getPresetInitial(item))}</div>`;
    return `
      <button type="button" class="preset-option${activeClass}" data-preset-key="${escHtml(item.key)}">
        ${logoHtml}
        <div class="preset-option-text">${escHtml(item.name)}</div>
      </button>`;
  }).join('');
}

function renderPresetTrigger() {
  const preset = getPresetByKey(currentPresetKey);
  if (!preset) {
    presetSelectLogo.removeAttribute('src');
    presetSelectLogo.style.display = 'none';
    presetSelectPlaceholder.style.display = 'flex';
    presetSelectPlaceholder.textContent = '?';
    presetSelectText.textContent = '不选择规则预设';
    return;
  }

  presetSelectText.textContent = preset.name;
  if (preset.logoUrl) {
    presetSelectLogo.src = preset.logoUrl;
    presetSelectLogo.style.display = 'block';
    presetSelectPlaceholder.style.display = 'none';
  } else {
    presetSelectLogo.removeAttribute('src');
    presetSelectLogo.style.display = 'none';
    presetSelectPlaceholder.style.display = 'flex';
    presetSelectPlaceholder.textContent = getPresetInitial(preset);
  }
}

function closePresetDropdown() {
  presetDropdownOpen = false;
  presetDropdown.classList.remove('open');
  btnPresetSelect.classList.remove('open');
}

function togglePresetDropdown() {
  presetDropdownOpen = !presetDropdownOpen;
  presetDropdown.classList.toggle('open', presetDropdownOpen);
  btnPresetSelect.classList.toggle('open', presetDropdownOpen);
}

function setPresetSelection(key, options = {}) {
  const preset = getPresetByKey(key);
  currentPresetKey = preset ? preset.key : '';

  if (preset) {
    if (preset.logoUrl) {
      void uploadPresetLogo(preset);
    } else if (modalLogoSource === 'upload' && modalLogoUrl) {
      setModalLogoState({
        previewUrl: modalLogoPreviewUrl || modalLogoUrl,
        uploading: false,
        tip: `已选择预设「${preset.name}」，当前无内置 logo，保留已上传图片`,
        source: 'upload'
      });
    } else {
      setModalLogoState({
        previewUrl: '',
        url: '',
        uploading: false,
        tip: `已选择预设「${preset.name}」，当前无内置 logo`,
        source: 'none'
      });
    }
  } else if (modalLogoSource === 'preset') {
    setModalLogoState({
      previewUrl: '',
      url: '',
      uploading: false,
      tip: '已清空预设 logo，保存后生效',
      source: 'none'
    });
  } else {
    renderModalLogo();
  }

  renderPresetOptions();
  renderPresetTrigger();
  closePresetDropdown();
}

function clearPresetSelection() {
  currentPresetKey = '';

  if (modalLogoSource === 'preset') {
    setModalLogoState({
      previewUrl: '',
      url: '',
      uploading: false,
      tip: '已清空预设 logo，保存后生效',
      source: 'none'
    });
  } else if (modalLogoSource === 'upload' && modalLogoUrl) {
    setModalLogoState({
      previewUrl: modalLogoPreviewUrl || modalLogoUrl,
      uploading: false,
      tip: '已清空预设，当前保留已上传图片',
      source: 'upload'
    });
  } else {
    setModalLogoState({
      previewUrl: '',
      url: '',
      uploading: false,
      tip: '已清空预设',
      source: 'none'
    });
  }

  renderPresetOptions();
  renderPresetTrigger();
  closePresetDropdown();
}

function getResolvedTokenLogoUrl(token) {
  if (token.logo_url) return token.logo_url;
  const preset = getPresetByKey(token.system_match_key);
  return preset && preset.logoUrl ? preset.logoUrl : '';
}

function getPersistedLogoUrl() {
  return modalLogoUrl;
}

async function uploadPresetLogo(preset) {
  const sessionId = modalSessionId;
  const presetKey = preset.key;

  setModalLogoState({
    previewUrl: preset.logoUrl,
    url: '',
    uploading: true,
    tip: `预设「${preset.name}」图片上传中...`,
    source: 'preset'
  });

  try {
    const response = await fetch(preset.logoUrl);
    if (!response.ok) {
      throw new Error(`fetch preset logo failed: ${response.status}`);
    }
    const blob = await response.blob();
    const extension = (preset.logoUrl.split('.').pop() || 'png').split('?')[0];
    const file = new File([blob], `${preset.key}.${extension}`, { type: blob.type || 'image/png' });
    const res = await API.uploadPic(file);
    if (res.code !== 0 || !res.obj || !res.obj.url) {
      throw new Error(res.msg || 'upload preset logo failed');
    }
    if (sessionId !== modalSessionId || currentPresetKey !== presetKey) {
      return;
    }
    setModalLogoState({
      previewUrl: res.obj.url,
      url: res.obj.url,
      uploading: false,
      tip: `已上传预设「${preset.name}」logo，保存后生效`,
      source: 'preset'
    });
  } catch {
    if (sessionId !== modalSessionId || currentPresetKey !== presetKey) {
      return;
    }
    setModalLogoState({
      previewUrl: preset.logoUrl,
      url: '',
      uploading: false,
      tip: `预设「${preset.name}」图片上传失败，请重试或改为手动上传`,
      source: 'preset'
    });
    showToast('预设图片上传失败，请检查网络');
  }
}

// ---- 登录/注册 tabs ----
document.querySelectorAll('.auth-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.auth-tab').forEach(item => item.classList.remove('active'));
    document.querySelectorAll('.auth-form').forEach(form => form.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('form-' + tab.dataset.tab).classList.add('active');
    document.getElementById('auth-error').textContent = '';
  });
});

document.getElementById('btn-login').addEventListener('click', async () => {
  const loginName = document.getElementById('login-name').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('auth-error');

  if (!loginName || !password) {
    errEl.textContent = '请输入用户名和密码';
    return;
  }

  errEl.textContent = '';
  try {
    const res = await API.login(loginName, password);
    if (res.code !== 0) {
      errEl.textContent = res.msg || '用户名或密码错误';
      return;
    }
    showAuthenticatedUI();
    await loadTokens();
    startTimer();
  } catch {
    errEl.textContent = '网络错误，请重试';
  }
});

document.getElementById('btn-register').addEventListener('click', async () => {
  const loginName = document.getElementById('reg-name').value.trim();
  const password = document.getElementById('reg-password').value;
  const userName = document.getElementById('reg-displayname').value.trim();
  const errEl = document.getElementById('auth-error');

  const nameErr = validateLoginName(loginName);
  if (nameErr) {
    errEl.textContent = nameErr;
    return;
  }
  const pwErr = validatePassword(password);
  if (pwErr) {
    errEl.textContent = pwErr;
    return;
  }

  errEl.textContent = '';
  try {
    const res = await API.register(loginName, password, userName);
    if (res.code !== 0) {
      errEl.textContent = res.msg || '注册失败';
      return;
    }
    const loginRes = await API.login(loginName, password);
    if (loginRes.code !== 0) {
      errEl.textContent = '注册成功，请手动登录';
      return;
    }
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
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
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
    chrome.tabs.query({ active: true, currentWindow: true }, currentTabs => {
      if (currentTabs[0]) {
        chrome.tabs.sendMessage(currentTabs[0].id, { type: 'TOKENS_UPDATED', tokens }).catch(() => {});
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
  if (!tokens.length) {
    renderEmpty();
    return;
  }

  const elapsed = TOTP.secondsElapsed();
  const remaining = TOTP.INTERVAL - elapsed;
  const expiring = remaining <= 5;
  const codes = await Promise.all(tokens.map(token => TOTP.now(token.secret)));
  const expiredDots = Math.floor(elapsed / 5);
  const dotColors = ['green', 'green', 'green', 'yellow', 'yellow', 'red'];
  const editIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const deleteIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';

  tokenList.innerHTML = tokens.map((token, index) => {
    const code = codes[index] || '------';
    const logoUrl = getResolvedTokenLogoUrl(token);
    const logoHtml = logoUrl
      ? `<img class="token-logo" src="${escHtml(logoUrl)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">`
      : '';
    const initials = (token.issuer || token.account || '?')[0].toUpperCase();
    const title = token.issuer || token.account || '未命名';
    const subtitle = token.account || token.issuer || '';
    const dotsHtml = dotColors.map((color, dotIndex) =>
      `<div class="countdown-dot ${dotIndex >= expiredDots ? `active ${color}` : ''}" data-idx="${dotIndex}"></div>`
    ).join('');
    return `
      <div class="token-item" data-index="${index}">
        ${logoHtml}
        <div class="token-logo-placeholder" style="${logoUrl ? 'display:none' : ''}">${initials}</div>
        <div class="token-main">
          <div class="token-info">
            <div class="token-title">${escHtml(title)}</div>
            <div class="token-subtitle">${escHtml(subtitle)}</div>
          </div>
          <div class="token-code-area">
            <div class="token-code${expiring ? ' expiring' : ''}" title="点击复制" data-index="${index}">${code}</div>
            <div class="token-code-footer">
              <div class="countdown-dots">${dotsHtml}</div>
              <div class="token-actions-menu${activeMenuIndex === index ? ' show' : ''}">
                <div class="token-actions">
                  <button class="action-btn" title="编辑" aria-label="编辑" data-action="edit" data-index="${index}">${editIcon}</button>
                  <button class="action-btn delete" title="删除" aria-label="删除" data-action="delete" data-index="${index}">${deleteIcon}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>`;
  }).join('');

  tokenList.querySelectorAll('.token-item').forEach((element, index) => {
    if (activeMenuIndex === index) element.classList.add('menu-open');
  });
}

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
  btnLogoUpload.textContent = modalLogoUploading ? '上传中...' : ((modalLogoPreviewUrl || modalLogoUrl) ? '更换图片' : '选择图片');
  btnLogoUpload.disabled = modalLogoUploading;
  btnPresetClear.disabled = modalLogoUploading || !currentPresetKey;
  btnLogoClear.disabled = modalLogoUploading || (!(modalLogoPreviewUrl || modalLogoUrl) && !currentPresetKey);
  btnLogoClear.textContent = currentPresetKey
    ? (modalLogoSource === 'upload' ? '恢复预设' : '清空预设')
    : '移除';
  btnModalSave.disabled = modalLogoUploading;

  if (modalLogoPreviewUrl || modalLogoUrl) {
    logoPreviewImage.src = modalLogoPreviewUrl || modalLogoUrl;
    logoPreviewImage.style.display = 'block';
    logoPreviewPlaceholder.style.display = 'none';
  } else {
    logoPreviewImage.removeAttribute('src');
    logoPreviewImage.style.display = 'none';
    logoPreviewPlaceholder.style.display = 'flex';
  }
}

function setModalLogoState({
  url = modalLogoUrl,
  previewUrl = modalLogoPreviewUrl,
  uploading = modalLogoUploading,
  tip = modalLogoTip,
  source = modalLogoSource
} = {}) {
  modalLogoUrl = url;
  modalLogoPreviewUrl = previewUrl;
  modalLogoUploading = uploading;
  modalLogoTip = tip;
  modalLogoSource = source;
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

function showTokenMenu(index) {
  activeMenuIndex = index;
  renderTokens();
}

function hideTokenMenu() {
  activeMenuIndex = null;
  clearLongPressTimer();
}

// ---- 复制验证码 ----
async function copyCode(index) {
  const token = tokens[index];
  if (!token) return;
  const code = await TOTP.now(token.secret);
  if (!code) {
    showToast('生成验证码失败');
    return;
  }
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
async function deleteToken(index) {
  const token = tokens[index];
  if (!confirm(`确定删除「${token.account}」?`)) return;
  try {
    const res = await API.deleteToken(token);
    if (res.code !== 0) {
      showToast('删除失败');
      return;
    }
    tokens.splice(index, 1);
    renderTokens();
    showToast('已删除');
  } catch {
    showToast('删除失败，请检查网络');
  }
}

// ---- 模态框 ----
function resetPresetAndLogoState() {
  currentPresetKey = '';
  setModalLogoState({
    previewUrl: '',
    url: '',
    uploading: false,
    tip: '支持上传后替换当前 logo',
    source: 'none'
  });
  renderPresetOptions();
  renderPresetTrigger();
  closePresetDropdown();
}

async function openAddModal() {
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
  resetPresetAndLogoState();
  modalOverlay.classList.add('active');
  renderModalLogo();
  inputSecret.focus();
}

async function openEditModal(index) {
  modalSessionId += 1;
  const token = tokens[index];
  const preset = getPresetByKey(token.system_match_key);

  editingId = token._id;
  currentPresetKey = token.system_match_key || '';
  modalTitle.textContent = '编辑密钥';
  inputSecret.value = '';
  inputAccount.value = token.account;
  inputIssuer.value = token.issuer || '';
  inputSecret.disabled = true;
  inputSecret.placeholder = '（保持不变）';
  errSecret.textContent = '';
  errAccount.textContent = '';
  inputLogoFile.value = '';

  if (token.logo_url) {
    setModalLogoState({
      previewUrl: token.logo_url,
      url: token.logo_url,
      uploading: false,
      tip: '可重新上传替换当前 logo',
      source: 'upload'
    });
  } else if (preset && preset.logoUrl) {
    void uploadPresetLogo(preset);
  } else {
    setModalLogoState({
      previewUrl: '',
      url: '',
      uploading: false,
      tip: currentPresetKey ? `当前预设「${preset ? preset.name : currentPresetKey}」未配置 logo` : '支持上传后替换当前 logo',
      source: 'none'
    });
  }

  modalOverlay.classList.add('active');
  renderModalLogo();
  renderPresetOptions();
  renderPresetTrigger();
  closePresetDropdown();
  inputAccount.focus();
}

function closeModal() {
  modalSessionId += 1;
  inputLogoFile.value = '';
  closePresetDropdown();
  modalOverlay.classList.remove('active');
}

document.getElementById('btn-modal-cancel').addEventListener('click', closeModal);
modalOverlay.addEventListener('click', event => {
  if (event.target === modalOverlay) closeModal();
});

btnModalSave.addEventListener('click', async () => {
  const secret = inputSecret.value.trim().toUpperCase();
  const account = inputAccount.value.trim();
  const issuer = inputIssuer.value.trim();

  errSecret.textContent = '';
  errAccount.textContent = '';

  let valid = true;
  if (!editingId) {
    if (!secret) {
      errSecret.textContent = '请输入 Secret';
      valid = false;
    } else if (!TOTP.isValidSecret(secret)) {
      errSecret.textContent = 'Secret 包含非法字符（不能含 0/1/8/9）';
      valid = false;
    }
  }
  if (!account) {
    errAccount.textContent = '请输入账号';
    valid = false;
  }
  if (!valid) return;
  if (modalLogoUploading) {
    showToast('图片上传中，请稍候');
    return;
  }
  const selectedPreset = getPresetByKey(currentPresetKey);
  if (selectedPreset && selectedPreset.logoUrl && !getPersistedLogoUrl()) {
    showToast('预设图片还未上传成功，请稍候或重试');
    return;
  }

  const token = {
    secret,
    account,
    issuer,
    logo_url: getPersistedLogoUrl(),
    system_match_key: currentPresetKey || ''
  };

  try {
    let res;
    if (editingId) {
      const existing = tokens.find(item => item._id === editingId);
      res = await API.editToken({ ...existing, account, issuer, logo_url: getPersistedLogoUrl(), system_match_key: currentPresetKey || '' });
    } else {
      res = await API.addToken(token);
    }
    if (res.code !== 0) {
      showToast('保存失败');
      return;
    }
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

  if (currentPresetKey && modalLogoSource === 'upload') {
    const preset = getPresetByKey(currentPresetKey);
    if (preset && preset.logoUrl) {
      void uploadPresetLogo(preset);
    } else {
      setModalLogoState({
        previewUrl: '',
        url: '',
        uploading: false,
        tip: '已移除自定义 logo，当前预设没有内置图片',
        source: 'none'
      });
    }
    return;
  }

  if (currentPresetKey) {
    clearPresetSelection();
    return;
  }

  setModalLogoState({
    previewUrl: '',
    url: '',
    uploading: false,
    tip: '已移除 logo，保存后生效',
    source: 'none'
  });
});

btnPresetClear.addEventListener('click', () => {
  if (modalLogoUploading) return;
  clearPresetSelection();
});

btnPresetSelect.addEventListener('click', event => {
  event.stopPropagation();
  togglePresetDropdown();
});

presetDropdown.addEventListener('click', event => {
  const item = event.target.closest('[data-preset-key]');
  if (!item) return;
  setPresetSelection(item.dataset.presetKey);
});

inputLogoFile.addEventListener('change', async event => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (file.type && !file.type.startsWith('image/')) {
    showToast('请选择图片文件');
    inputLogoFile.value = '';
    return;
  }

  setModalLogoState({
    uploading: true,
    tip: '图片上传中...',
    source: modalLogoSource
  });
  const sessionId = modalSessionId;

  try {
    const res = await API.uploadPic(file);
    if (res.code !== 0 || !res.obj || !res.obj.url) {
      throw new Error(res.msg || 'upload failed');
    }
    if (sessionId !== modalSessionId) return;
    setModalLogoState({
      previewUrl: res.obj.url,
      url: res.obj.url,
      uploading: false,
      tip: '图片已上传，保存后生效',
      source: 'upload'
    });
  } catch {
    if (sessionId !== modalSessionId) return;
    setModalLogoState({
      uploading: false,
      tip: modalLogoPreviewUrl || modalLogoUrl ? '上传失败，当前保留已选 logo' : '上传失败，请重试',
      source: modalLogoSource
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

tokenList.addEventListener('pointerdown', event => {
  const item = event.target.closest('.token-item');
  if (!item || event.target.closest('[data-action]')) return;
  clearLongPressTimer();
  const index = parseInt(item.dataset.index, 10);
  longPressTimer = setTimeout(() => {
    showTokenMenu(index);
    longPressTimer = null;
  }, 420);
});

['pointerup', 'pointerleave', 'pointercancel'].forEach(eventName => {
  tokenList.addEventListener(eventName, clearLongPressTimer);
});

tokenList.addEventListener('click', event => {
  const actionEl = event.target.closest('[data-action]');
  if (actionEl) {
    event.stopPropagation();
    const index = parseInt(actionEl.dataset.index, 10);
    if (actionEl.dataset.action === 'edit') openEditModal(index);
    if (actionEl.dataset.action === 'delete') deleteToken(index);
    hideTokenMenu();
    return;
  }

  const codeEl = event.target.closest('.token-code');
  if (codeEl) {
    copyCode(parseInt(codeEl.dataset.index, 10));
    return;
  }

  const item = event.target.closest('.token-item');
  if (item && activeMenuIndex !== parseInt(item.dataset.index, 10)) {
    hideTokenMenu();
    renderTokens();
  }
});

document.addEventListener('click', event => {
  if (!event.target.closest('.preset-select')) {
    closePresetDropdown();
  }
  if (!event.target.closest('.token-item')) {
    if (activeMenuIndex !== null) {
      hideTokenMenu();
      renderTokens();
    }
  }
});

// ---- 初始化 ----
(async () => {
  renderPresetOptions();
  renderPresetTrigger();
  const token = await API.getToken();
  if (token) {
    showAuthenticatedUI();
    await loadTokens();
    startTimer();
  } else {
    showLoginUI();
  }
})();
