/**
 * popup.js - 弹窗主逻辑
 */

let tokens = [];
let editingId = null;
let timerHandle = null;
let toastTimer;
let rows = [];
let loadVersion = 0;
let loadingTokens = false;
let hasCachedList = false;
let savingOrder = false;
let drag = null;
let codePeriod = null;
let confirmAction = null;
let modalLogoUrl = '';
let modalLogoPreviewUrl = '';
let modalLogoUploading = false;
let modalLogoTip = '';
let modalLogoSource = 'none';
let modalSessionId = 0;
let currentPresetKey = '';

const presetEntries = normalizePresetEntries(window.systemRuleMatchMap || {});

// ---- DOM 引用 ----
const tokenList = document.getElementById('token-list');
const tokenScroll = document.getElementById('token-scroll');
const searchField = document.getElementById('search-field');
const tokenSearch = document.getElementById('token-search');
const tokenEmpty = document.getElementById('token-empty');
const vaultStatus = document.getElementById('vault-status');
const toolbarActions = document.getElementById('toolbar-actions');
const tokenSection = document.getElementById('token-section');
const authSection = document.getElementById('auth-section');
const modalOverlay = document.getElementById('modal-overlay');
const editorForm = document.getElementById('editor-form');
const editorFields = editorForm.querySelector('fieldset');
const editorError = document.getElementById('editor-error');
const modalTitle = document.getElementById('modal-title');
const confirmDialog = document.getElementById('confirm-dialog');
const confirmForm = document.getElementById('confirm-form');
const confirmFields = confirmForm.querySelector('fieldset');
const confirmError = document.getElementById('confirm-error');
const confirmButton = document.getElementById('btn-confirm');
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
const cycleProgress = document.getElementById('cycle-progress');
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
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.textContent = ''; }, duration);
}

function setMessage(element, message = '') {
  element.textContent = message;
  element.hidden = !message;
}

// ---- 预设 ----
function normalizePresetEntries(ruleMap) {
  return Object.entries(ruleMap).map(([key, rule]) => ({
    key,
    name: rule.name || key,
    logoUrl: rule.logo ? chrome.runtime.getURL(rule.logo) : ''
  })).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

function getPresetByKey(key) {
  if (!key) return null;
  return presetEntries.find(item => item.key === key) || null;
}

function getInitial(title) {
  return Array.from(title.trim())[0]?.toUpperCase() || '?';
}

function renderPresetOptions() {
  presetDropdown.replaceChildren(...presetEntries.map(preset => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'preset-option';
    option.dataset.presetKey = preset.key;
    option.classList.toggle('active', preset.key === currentPresetKey);

    const logo = document.createElement('span');
    logo.className = 'preset-select-placeholder';
    const name = document.createElement('span');
    name.className = 'preset-option-text';
    name.textContent = preset.name;
    option.append(logo, name);
    fillLogo(logo, getInitial(preset.name), [preset.logoUrl]);
    return option;
  }));
}

function renderPresetTrigger() {
  const preset = getPresetByKey(currentPresetKey);
  presetSelectText.textContent = preset?.name || '选择规则预设';
  presetSelectPlaceholder.textContent = getInitial(preset?.name || '');
  updateLogoPreview(presetSelectLogo, presetSelectPlaceholder, preset?.logoUrl);
}

function setPresetDropdown(open) {
  presetDropdown.hidden = !open;
  btnPresetSelect.setAttribute('aria-expanded', String(open));
}

function setPresetSelection(key) {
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
  setPresetDropdown(false);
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
  setPresetDropdown(false);
}

function getTokenLogoSources(token) {
  const saved = typeof token.logo_url === 'string' ? token.logo_url.trim() : '';
  const legacy = saved.match(/^(?:\.\.\/)*\.?\/?(?:static|res)\/logo\/([a-z0-9]+\.png)$/i)?.[1];
  const preset = getPresetByKey(token.system_match_key === 'qnap' ? 'qanp' : token.system_match_key);
  const savedUrl = legacy ? chrome.runtime.getURL('res/logo/' + legacy) : saved;
  return [...new Set([savedUrl, preset?.logoUrl].filter(Boolean))];
}

function fillLogo(tile, initial, sources) {
  tile.textContent = initial;
  tile.setAttribute('aria-hidden', 'true');
  const [url, ...remaining] = sources.filter(Boolean);
  if (!url) return;

  const image = new Image();
  image.alt = '';
  image.onload = () => tile.replaceChildren(image);
  image.onerror = () => fillLogo(tile, initial, remaining);
  image.src = url;
}

function updateLogoPreview(image, placeholder, url) {
  if (url && image.getAttribute('src') === url) return;
  image.hidden = true;
  placeholder.hidden = false;
  if (!url) {
    image.removeAttribute('src');
    return;
  }

  image.onload = () => {
    image.hidden = false;
    placeholder.hidden = true;
  };
  image.src = url;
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
  }
}

// ---- 登录与数据加载 ----
const authError = document.getElementById('auth-error');
const authTabs = document.querySelectorAll('.auth-tab');

authTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    authTabs.forEach(item => {
      const selected = item === tab;
      item.setAttribute('aria-pressed', String(selected));
      document.getElementById('form-' + item.dataset.tab).hidden = !selected;
    });
    setMessage(authError);
  });
});

document.querySelectorAll('.auth-form').forEach(form => {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;

    const registering = form.id === 'form-register';
    const prefix = registering ? 'reg' : 'login';
    const loginName = document.getElementById(prefix + '-name').value.trim();
    const password = document.getElementById(prefix + '-password').value;
    const error = registering
      ? validateLoginName(loginName) || validatePassword(password)
      : (!loginName || !password ? '请输入用户名和密码' : '');
    setMessage(authError, error);
    if (error) return;

    submit.disabled = true;
    authTabs.forEach(tab => { tab.disabled = true; });
    try {
      if (registering) {
        const nickname = document.getElementById('reg-displayname').value.trim();
        const result = await API.register(loginName, password, nickname);
        if (result.code !== 0) {
          setMessage(authError, result.msg || '注册失败');
          return;
        }
      }

      const result = await API.login(loginName, password);
      if (result.code !== 0) {
        setMessage(authError, registering ? '注册成功，请手动登录' : (result.msg || '用户名或密码错误'));
        return;
      }

      form.reset();
      if (registering) showToast('注册成功');
      showAuthenticatedUI();
      await loadTokens();
    } catch {
      setMessage(authError, '网络错误，请重试');
    } finally {
      submit.disabled = false;
      authTabs.forEach(tab => { tab.disabled = false; });
    }
  });
});

function showLoginUI() {
  loadVersion += 1;
  loadingTokens = false;
  hasCachedList = false;
  clearDrag();
  document.getElementById('startup').hidden = true;
  authSection.hidden = false;
  tokenSection.hidden = true;
  toolbarActions.hidden = true;
  tokenSearch.value = '';
  tokens = [];
  rows = [];
  tokenList.replaceChildren();
  clearInterval(timerHandle);
  timerHandle = null;
}

function showAuthenticatedUI() {
  document.getElementById('startup').hidden = true;
  authSection.hidden = true;
  tokenSection.hidden = false;
  toolbarActions.hidden = false;
  updateCountdown();
  timerHandle = setInterval(updateCountdown, 1000);
}

async function loadTokens() {
  const version = ++loadVersion;
  loadingTokens = true;
  clearDrag();
  updateListControls();
  vaultStatus.classList.remove('error');
  setMessage(vaultStatus, '正在加载密钥…');
  tokenEmpty.hidden = true;

  try {
    const records = await API.getAllTokens();
    if (version !== loadVersion) return false;

    tokens = validTokens(records);
    hasCachedList = true;
    setMessage(vaultStatus);
    renderTokens();
    await updateTokenCache();
    return true;
  } catch {
    if (version !== loadVersion) return false;
    vaultStatus.classList.add('error');
    setMessage(vaultStatus, hasCachedList ? '刷新失败，仍可使用本地缓存' : '加载失败，请点击「刷新」重试');
    return false;
  } finally {
    if (version === loadVersion) {
      loadingTokens = false;
      updateListControls();
    }
  }
}

function validTokens(records) {
  return records.filter(token => token && typeof token === 'object' && !Array.isArray(token));
}

async function updateTokenCache() {
  try {
    await chrome.storage.local.set({ tokens_cache: tokens });
  } catch {
    vaultStatus.classList.add('error');
    setMessage(vaultStatus, '无法写入本地缓存，请保留此窗口');
  }
}

// ---- 密钥列表 ----
const editIcon = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const deleteIcon = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 5v6m4-6v6"/></svg>';

function tokenAction(label, icon, action, className = 'action-btn') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.innerHTML = icon;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', action);
  return button;
}

function renderTokens() {
  clearDrag();
  rows = tokens.map(token => {
    const title = String(token.issuer || token.account || '未命名');
    const account = String(token.account || '');
    const element = document.createElement('li');
    element.className = 'token-item';

    const logo = document.createElement('span');
    logo.className = 'token-logo';
    fillLogo(logo, getInitial(title), getTokenLogoSources(token));

    const info = document.createElement('div');
    info.className = 'token-info';
    const heading = document.createElement('div');
    heading.className = 'token-title';
    heading.textContent = heading.title = title;
    info.append(heading);
    if (token.issuer && account && account !== title) {
      const subtitle = document.createElement('div');
      subtitle.className = 'token-subtitle muted';
      subtitle.textContent = subtitle.title = account;
      info.append(subtitle);
    }

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'token-code';
    copy.textContent = '··· ···';
    copy.disabled = true;
    copy.addEventListener('click', () => copyCode(token));

    const actions = document.createElement('div');
    actions.className = 'token-actions actions';
    const name = account ? `「${account}」` : `「${title}」`;
    const edit = tokenAction('编辑' + name, editIcon, () => openEditModal(token));
    const remove = tokenAction('删除' + name, deleteIcon, () => deleteToken(token), 'action-btn danger');
    actions.append(edit, remove);

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'sort-handle';
    handle.title = '拖动排序';
    handle.setAttribute('aria-label', '调整' + name + '的顺序');
    handle.setAttribute('aria-describedby', 'sort-help');
    element.append(handle, logo, info, copy, actions);

    const row = { token, element, copy, title, handle, edit, remove };
    bindSortHandle(row);
    return row;
  });

  tokenList.replaceChildren(...rows.map(row => row.element));
  searchField.hidden = !rows.length;
  if (!rows.length) tokenSearch.value = '';
  filterTokens();
  codePeriod = null;
  updateCountdown();
}

function filterTokens() {
  clearDrag();
  const query = tokenSearch.value.trim().toLowerCase();
  for (const { token, element } of rows) {
    element.hidden = ![token.account, token.issuer].some(value => String(value || '').toLowerCase().includes(query));
  }

  setMessage(tokenEmpty, rows.some(row => !row.element.hidden) || !vaultStatus.hidden
    ? ''
    : (rows.length ? '没有匹配的账号或发行方。' : '还没有密钥，可以点击「添加密钥」。'));
  updateListControls();
}

tokenSearch.addEventListener('input', filterTokens);

function visibleRows() {
  return rows.filter(row => !row.element.hidden);
}

function updateListControls() {
  const ids = rows.map(row => row.token._id);
  const sortable = visibleRows().length > 1 &&
    ids.every(id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id)) &&
    new Set(ids.map(id => id.toLowerCase())).size === ids.length;
  const sortDisabled = loadingTokens || savingOrder;
  btnRefresh.disabled = sortDisabled;
  btnAdd.disabled = sortDisabled;
  btnLogout.disabled = savingOrder;
  for (const { handle, edit, remove } of rows) {
    handle.hidden = !sortable;
    handle.setAttribute('aria-disabled', String(sortDisabled));
    edit.disabled = remove.disabled = sortDisabled;
  }
}

function canMove(row) {
  return !row.element.hidden && !row.handle.hidden && row.handle.getAttribute('aria-disabled') !== 'true';
}

function setRowOrder(order) {
  const focused = document.activeElement;
  rows = order;
  tokens = order.map(row => row.token);
  tokenList.append(...order.map(row => row.element));
  if (tokenList.contains(focused)) focused.focus({ preventScroll: true });
}

async function reorder(source, target) {
  if (source === target || !canMove(source) || !canMove(target)) return;

  const before = rows;
  const visible = visibleRows();
  const from = visible.indexOf(source);
  const to = visible.indexOf(target);
  visible.splice(from, 1);
  visible.splice(to, 0, source);
  let index = 0;
  const next = before.map(row => row.element.hidden ? row : visible[index++]);

  savingOrder = true;
  updateListControls();
  setRowOrder(next);
  showToast('正在保存顺序…');
  try {
    const result = await API.sortTokens(next.map(row => row.token._id));
    if (typeof result?.code !== 'number') throw new Error('无法确认排序结果');
    if (result.code !== 0) {
      setRowOrder(before);
      showToast(result.msg || '排序保存失败，请重试', 3000);
      return;
    }
    await updateTokenCache();
    showToast('已保存顺序');
  } catch {
    setRowOrder(before);
    const synced = await loadTokens();
    showToast(synced ? '已重新同步顺序，请确认排序结果' : '无法确认排序，请刷新后重试', 3000);
  } finally {
    savingOrder = false;
    updateListControls();
  }
}

function dropTargetAt(x, y) {
  const element = document.elementFromPoint(x, y)?.closest('.token-item');
  return rows.find(row => row.element === element && row !== drag.source && canMove(row));
}

function highlightDropTarget(target) {
  if (target === drag.target) return;
  drag.target?.element.classList.remove('drop-before', 'drop-after');
  if (target) {
    const follows = drag.source.element.compareDocumentPosition(target.element) & Node.DOCUMENT_POSITION_FOLLOWING;
    target.element.classList.add(follows ? 'drop-after' : 'drop-before');
  }
  drag.target = target;
}

function paintDrag() {
  const { x, y } = drag;
  const bounds = tokenScroll.getBoundingClientRect();
  const edge = 32;
  if (x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
    if (y < bounds.top + edge) tokenScroll.scrollTop -= Math.ceil((bounds.top + edge - y) / 4);
    else if (y > bounds.bottom - edge) tokenScroll.scrollTop += Math.ceil((y - bounds.bottom + edge) / 4);
  }
  highlightDropTarget(dropTargetAt(x, y));
  drag.frame = requestAnimationFrame(paintDrag);
}

function clearDrag() {
  if (!drag) return;
  highlightDropTarget(undefined);
  const { source, pointerId, frame } = drag;
  drag = null;
  cancelAnimationFrame(frame);
  tokenScroll.classList.remove('is-sorting');
  source.element.classList.remove('is-dragging');
  if (source.handle.hasPointerCapture(pointerId)) source.handle.releasePointerCapture(pointerId);
}

function bindSortHandle(row) {
  const { handle, element } = row;
  handle.addEventListener('pointerdown', event => {
    if (drag || !canMove(row) || !event.isPrimary || event.button !== 0) return;
    drag = { source: row, pointerId: event.pointerId, x: event.clientX, y: event.clientY, frame: 0 };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (!drag.frame) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      element.classList.add('is-dragging');
      tokenScroll.classList.add('is-sorting');
      drag.frame = requestAnimationFrame(paintDrag);
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  handle.addEventListener('pointerup', event => {
    if (drag?.pointerId !== event.pointerId) return;
    const target = drag.frame && dropTargetAt(event.clientX, event.clientY);
    clearDrag();
    if (target) void reorder(row, target);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    handle.addEventListener(type, event => {
      if (drag?.pointerId === event.pointerId) clearDrag();
    });
  }
  handle.addEventListener('keydown', event => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step || drag || !canMove(row)) return;
    event.preventDefault();
    const visible = visibleRows();
    const target = visible[visible.indexOf(row) + step];
    if (target) {
      void reorder(row, target);
      handle.scrollIntoView({ block: 'nearest' });
    }
  });
}

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !drag) return;
  event.preventDefault();
  clearDrag();
});

function updateCountdown() {
  const now = Math.floor(Date.now() / 1000);
  const period = Math.floor(now / TOTP.INTERVAL);
  const remaining = TOTP.INTERVAL - now % TOTP.INTERVAL;
  countdownSeconds.textContent = String(remaining);
  cycleProgress.style.strokeDashoffset = String(TOTP.INTERVAL - remaining);
  tokenSection.dataset.countdown = remaining <= 5 ? 'ending' : remaining <= 15 ? 'warning' : 'fresh';

  if (period === codePeriod || !rows.length) return;
  codePeriod = period;
  for (const row of rows) void updateCode(row, period);
}

async function updateCode({ token, copy, title }, period) {
  const code = await TOTP.now(token.secret);
  if (period !== codePeriod || !copy.isConnected) return;
  copy.textContent = code ? code.slice(0, 3) + ' ' + code.slice(3) : '··· ···';
  copy.disabled = !code;
  copy.title = code ? '点击复制验证码' : '无法生成验证码，请检查密钥';
  copy.setAttribute('aria-label', code ? `复制 ${title} 的验证码 ${copy.textContent}` : copy.title);
}

async function copyCode(token) {
  const code = await TOTP.now(token.secret);
  if (!code) {
    showToast('生成验证码失败');
    return;
  }

  try {
    await navigator.clipboard.writeText(code);
    showToast('已复制验证码');
  } catch {
    showToast('复制失败，请重试');
  }
}

// ---- 操作确认 ----
function openConfirmation(title, message, action) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-message').textContent = message;
  confirmButton.textContent = title;
  confirmAction = action;
  setMessage(confirmError);
  confirmDialog.showModal();
}

function deleteToken(token) {
  openConfirmation('删除密钥', `确定删除「${token.account || token.issuer || '未命名'}」的密钥？`, async () => {
    const result = await API.deleteToken(token);
    if (result.code !== 0) return result.msg || '删除失败，请重试';
    tokens = tokens.filter(item => item !== token && (!token._id || item._id !== token._id));
    renderTokens();
    await updateTokenCache();
    showToast('已删除密钥');
  });
}

btnLogout.addEventListener('click', () => {
  openConfirmation('退出登录', '确定退出当前 XZ Auth 账号？', async () => {
    await API.clearToken();
    showLoginUI();
  });
});

confirmForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!confirmAction || confirmFields.disabled) return;

  confirmFields.disabled = true;
  setMessage(confirmError);
  try {
    const error = await confirmAction();
    if (error) setMessage(confirmError, error);
    else {
      confirmDialog.close();
      if (!authSection.hidden) authSection.querySelector('form:not([hidden]) input').focus();
    }
  } catch {
    setMessage(confirmError, '操作失败，请重试');
  } finally {
    confirmFields.disabled = false;
  }
});

document.getElementById('btn-confirm-cancel').addEventListener('click', () => confirmDialog.close());
confirmDialog.addEventListener('cancel', event => {
  if (confirmFields.disabled) event.preventDefault();
});

// ---- 密钥编辑 ----
function renderModalLogo() {
  logoPreviewPlaceholder.textContent = getInitial(inputIssuer.value.trim() || inputAccount.value.trim());
  setMessage(logoUploadTip, modalLogoTip);

  btnLogoUpload.textContent = modalLogoUploading ? '上传中...' : ((modalLogoPreviewUrl || modalLogoUrl) ? '更换图片' : '选择图片');
  btnLogoUpload.disabled = modalLogoUploading;
  btnPresetClear.disabled = modalLogoUploading || !currentPresetKey;
  btnLogoClear.disabled = modalLogoUploading || (!(modalLogoPreviewUrl || modalLogoUrl) && !currentPresetKey);
  btnLogoClear.textContent = currentPresetKey
    ? (modalLogoSource === 'upload' ? '恢复预设' : '清空预设')
    : '移除';
  btnModalSave.disabled = modalLogoUploading;

  updateLogoPreview(logoPreviewImage, logoPreviewPlaceholder, modalLogoPreviewUrl || modalLogoUrl);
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

function resetPresetAndLogoState() {
  currentPresetKey = '';
  setModalLogoState({
    previewUrl: '',
    url: '',
    uploading: false,
    tip: '',
    source: 'none'
  });
  renderPresetOptions();
  renderPresetTrigger();
  setPresetDropdown(false);
}

function showEditor(token) {
  modalSessionId += 1;
  editingId = token?._id ?? null;
  modalTitle.textContent = token ? '编辑密钥' : '添加密钥';
  inputSecret.value = '';
  inputSecret.disabled = Boolean(token);
  document.getElementById('secret-field').hidden = Boolean(token);
  inputAccount.value = token?.account || '';
  inputIssuer.value = token?.issuer || '';
  setFieldError(inputSecret, errSecret);
  setFieldError(inputAccount, errAccount);
  setMessage(editorError);
  inputLogoFile.value = '';
  resetPresetAndLogoState();
}

function openAddModal() {
  showEditor();
  modalOverlay.showModal();
  inputSecret.focus();
}

function openEditModal(token) {
  showEditor(token);
  currentPresetKey = token.system_match_key || '';
  const preset = getPresetByKey(currentPresetKey);
  if (token.logo_url) {
    setModalLogoState({ previewUrl: getTokenLogoSources(token)[0], url: token.logo_url, source: 'upload' });
  } else if (preset?.logoUrl) {
    void uploadPresetLogo(preset);
  }

  renderPresetOptions();
  renderPresetTrigger();
  modalOverlay.showModal();
  inputAccount.focus();
}

function setFieldError(input, element, message = '') {
  setMessage(element, message);
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

document.getElementById('btn-modal-cancel').addEventListener('click', () => modalOverlay.close());

modalOverlay.addEventListener('cancel', event => {
  if (editorFields.disabled) {
    event.preventDefault();
  } else if (!presetDropdown.hidden) {
    event.preventDefault();
    setPresetDropdown(false);
    btnPresetSelect.focus();
  }
});

modalOverlay.addEventListener('close', () => {
  if (modalOverlay.open) return;
  modalSessionId += 1;
  inputSecret.value = '';
  inputLogoFile.value = '';
  setPresetDropdown(false);
});

editorForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (editorFields.disabled || modalLogoUploading) return;

  const secret = inputSecret.value.trim().toUpperCase();
  const account = inputAccount.value.trim();
  const issuer = inputIssuer.value.trim();
  const secretError = inputSecret.disabled ? '' : (!secret
    ? '请输入 Base32 密钥'
    : (/^[A-Z2-7]+=*$/.test(secret) && Base32.decode(secret).length ? '' : '请输入有效的 Base32 密钥'));
  setFieldError(inputSecret, errSecret, secretError);
  setFieldError(inputAccount, errAccount, account ? '' : '请输入账号');
  setMessage(editorError);
  if (secretError || !account) {
    (secretError ? inputSecret : inputAccount).focus();
    return;
  }

  const selectedPreset = getPresetByKey(currentPresetKey);
  if (selectedPreset?.logoUrl && !modalLogoUrl) {
    setMessage(editorError, '预设图片尚未上传成功，请重试或清空预设');
    return;
  }

  const details = { account, issuer, logo_url: modalLogoUrl, system_match_key: currentPresetKey };
  editorFields.disabled = true;
  try {
    const existing = inputSecret.disabled && tokens.find(item => item._id === editingId);
    if (inputSecret.disabled && !existing) {
      setMessage(editorError, '该密钥已不存在，请关闭窗口后刷新列表');
      return;
    }
    const result = existing
      ? await API.editToken({ ...existing, ...details })
      : await API.addToken({ secret, ...details });
    if (result.code !== 0) {
      setMessage(editorError, result.msg || '保存失败，请重试');
      return;
    }
    if (existing) {
      tokens = tokens.map(item => item._id === editingId ? { ...item, ...details } : item);
      renderTokens();
      await updateTokenCache();
    }
    editorFields.disabled = false;
    modalOverlay.close();
    showToast('已保存密钥');
    if (!existing) void loadTokens();
  } catch {
    setMessage(editorError, '保存失败，请检查网络');
  } finally {
    editorFields.disabled = false;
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

btnPresetSelect.addEventListener('click', () => {
  setPresetDropdown(presetDropdown.hidden);
});

presetDropdown.addEventListener('click', event => {
  const item = event.target.closest('[data-preset-key]');
  if (!item || modalLogoUploading) return;
  setPresetSelection(item.dataset.presetKey);
  btnPresetSelect.focus();
});

inputLogoFile.addEventListener('change', async event => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (file.type && !file.type.startsWith('image/')) {
    setMessage(editorError, '请选择图片文件');
    inputLogoFile.value = '';
    return;
  }

  setMessage(editorError);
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
  } finally {
    if (sessionId === modalSessionId) inputLogoFile.value = '';
  }
});

[inputAccount, inputIssuer].forEach(input => {
  input.addEventListener('input', renderModalLogo);
});

btnAdd.addEventListener('click', openAddModal);
btnRefresh.addEventListener('click', loadTokens);

document.addEventListener('click', event => {
  if (!event.target.closest('.preset-select')) setPresetDropdown(false);
});

(async () => {
  if (await API.getToken()) {
    const cached = await API.getCachedTokens().catch(() => null);
    showAuthenticatedUI();
    if (cached) {
      tokens = validTokens(cached);
      hasCachedList = true;
      renderTokens();
    } else {
      await loadTokens();
    }
  } else {
    showLoginUI();
  }
})();
