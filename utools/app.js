const state = {
  tokens: [],
  hasCachedList: false,
  editingToken: null,
  loadingSession: null,
  lastTimeStep: -1,
  sessionId: 0,
  modalSessionId: 0,
  renderId: 0,
  uploading: false,
  mode: 'main'
};

const elements = {
  authView: document.getElementById('auth-view'),
  vaultView: document.getElementById('vault-view'),
  authError: document.getElementById('auth-error'),
  tokenList: document.getElementById('token-list'),
  listView: document.getElementById('list-view'),
  quickTokenList: document.getElementById('quick-token-list'),
  quickListStatus: document.getElementById('quick-list-status'),
  quickCountdown: document.getElementById('quick-countdown'),
  quickProgressBar: document.getElementById('quick-progress-bar'),
  statusBar: document.getElementById('status-bar'),
  searchInput: document.getElementById('search-input'),
  countdown: document.getElementById('countdown'),
  modal: document.getElementById('modal'),
  modalTitle: document.getElementById('modal-title'),
  secretField: document.getElementById('secret-field'),
  secret: document.getElementById('token-secret'),
  account: document.getElementById('token-account'),
  issuer: document.getElementById('token-issuer'),
  matchKey: document.getElementById('token-match-key'),
  logoUrl: document.getElementById('token-logo-url'),
  logoPreview: document.getElementById('logo-preview'),
  logoFile: document.getElementById('logo-file'),
  uploadButton: document.getElementById('upload-button'),
  saveButton: document.getElementById('save-button'),
  tokenError: document.getElementById('token-error'),
  toast: document.getElementById('toast')
};

let toastTimer;

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 1800);
}

function setBusy(button, busy, text) {
  if (!button.dataset.label) button.dataset.label = button.textContent;
  button.disabled = busy;
  button.textContent = busy ? text : button.dataset.label;
}

function showAuth() {
  state.mode = 'main';
  state.sessionId += 1;
  state.renderId += 1;
  state.loadingSession = null;
  elements.authView.classList.remove('hidden');
  elements.vaultView.classList.add('hidden');
  elements.listView.classList.add('hidden');
  state.tokens = [];
  state.hasCachedList = false;
}

function showVault() {
  state.mode = 'main';
  elements.authView.classList.add('hidden');
  elements.vaultView.classList.remove('hidden');
  elements.listView.classList.add('hidden');
}

function showQuickList() {
  state.mode = 'list';
  state.sessionId += 1;
  state.loadingSession = null;
  elements.authView.classList.add('hidden');
  elements.vaultView.classList.add('hidden');
  elements.listView.classList.remove('hidden');
  elements.quickListStatus.classList.add('hidden');

  if (!window.xzMfa.hasToken()) {
    elements.quickTokenList.innerHTML = '<div class="quick-list-empty"><strong>尚未登录</strong><span>请先输入 xzmfa 进入主页登录</span></div>';
    return;
  }
  showCachedTokens();
}

function setStatus(message = '') {
  elements.statusBar.textContent = message;
  elements.statusBar.classList.toggle('hidden', !message);
}

function setQuickListStatus(message = '') {
  elements.quickListStatus.textContent = message;
  elements.quickListStatus.classList.toggle('hidden', !message);
}

function getErrorMessage(error, fallback) {
  return error && error.message ? error.message : fallback;
}

function tokensMatch(left, right) {
  const fields = ['_id', 'secret', 'account', 'issuer', 'system_match_key', 'logo_url'];
  return left.length === right.length && left.every((token, index) =>
    fields.every(field => token[field] === right[index][field]));
}

function activeTokenList() {
  return state.mode === 'list' ? elements.quickTokenList : elements.tokenList;
}

function showCachedTokens() {
  const cached = window.xzMfa.getCachedTokens();
  if (!cached) {
    void loadTokens();
    return;
  }
  state.tokens = cached;
  state.hasCachedList = true;
  setStatus('');
  setQuickListStatus('');
  void renderTokens();
}

async function loadTokens() {
  const sessionId = state.sessionId;
  if (state.loadingSession === sessionId) return;
  state.loadingSession = sessionId;
  setStatus('');
  setQuickListStatus('');
  if (!state.hasCachedList) {
    if (state.mode === 'list') {
      elements.quickTokenList.innerHTML = '<div class="quick-list-empty"><strong>正在同步</strong><span>正在获取 MFA 数据...</span></div>';
    } else {
      elements.tokenList.innerHTML = '<div class="empty-state"><strong>正在同步</strong>从当前账号获取 MFA 数据...</div>';
    }
  }
  try {
    const tokens = await window.xzMfa.getAllTokens();
    if (sessionId !== state.sessionId) return;
    const canUpdateInPlace = tokensMatch(state.tokens, tokens);
    state.tokens = tokens;
    state.hasCachedList = true;
    state.lastTimeStep = Math.floor(Date.now() / 1000 / TOTP.INTERVAL);
    if (!canUpdateInPlace || !await refreshVisibleCodes()) await renderTokens();
  } catch (error) {
    if (sessionId !== state.sessionId) return;
    const reason = getErrorMessage(error, '加载失败，请检查网络');
    const message = state.hasCachedList ? '刷新失败，仍可使用本地缓存。' + reason : reason;
    if (state.mode === 'list') {
      setQuickListStatus(message);
      if (!state.hasCachedList) elements.quickTokenList.replaceChildren();
    } else {
      setStatus(message);
      if (!state.hasCachedList) elements.tokenList.replaceChildren();
    }
  } finally {
    if (state.loadingSession === sessionId) state.loadingSession = null;
  }
}

function filteredTokens() {
  if (state.mode === 'list') return state.tokens;
  const keyword = elements.searchInput.value.trim().toLowerCase();
  if (!keyword) return state.tokens;
  return state.tokens.filter(token => [token.issuer, token.account, token.system_match_key]
    .some(value => String(value || '').toLowerCase().includes(keyword)));
}

function createLogo(token) {
  const fallback = document.createElement('div');
  fallback.className = 'token-fallback';
  fallback.textContent = String(token.issuer || token.account || '?').charAt(0).toUpperCase();
  if (!token.logo_url) return fallback;

  const image = document.createElement('img');
  image.className = 'token-logo';
  image.alt = '';
  image.src = token.logo_url;
  image.addEventListener('error', () => image.replaceWith(fallback), { once: true });
  return image;
}

async function renderTokens() {
  const renderId = ++state.renderId;
  const sessionId = state.sessionId;
  const tokens = filteredTokens();
  if (state.mode === 'list') {
    await renderQuickTokens(tokens, renderId, sessionId);
    return;
  }
  if (!tokens.length) {
    if (renderId !== state.renderId || sessionId !== state.sessionId) return;
    elements.tokenList.replaceChildren();
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = state.tokens.length
      ? '<strong>没有匹配结果</strong>换个关键词试试'
      : '<strong>保险库还是空的</strong>点击“新建密钥”添加第一条 MFA';
    elements.tokenList.appendChild(empty);
    return;
  }

  const codes = await Promise.all(tokens.map(token => TOTP.now(token.secret)));
  if (renderId !== state.renderId || sessionId !== state.sessionId) return;
  elements.tokenList.replaceChildren();
  const expiring = TOTP.remaining() <= 5;
  tokens.forEach((token, index) => {
    const card = document.createElement('article');
    card.className = 'token-card';
    card.appendChild(createLogo(token));

    const details = document.createElement('div');
    details.className = 'token-details';
    const title = document.createElement('strong');
    title.textContent = token.issuer || token.account || '未命名';
    const subtitle = document.createElement('span');
    subtitle.textContent = token.account || token.issuer || '';
    details.append(title, subtitle);

    const codeArea = document.createElement('div');
    codeArea.className = 'code-area';
    const codeButton = document.createElement('button');
    codeButton.className = `token-code${expiring ? ' danger' : ''}`;
    codeButton.type = 'button';
    codeButton.title = '点击复制验证码';
    codeButton.textContent = codes[index] || '------';
    codeButton.addEventListener('click', () => copyCode(token));
    const actions = document.createElement('div');
    actions.className = 'card-actions';
    const editButton = document.createElement('button');
    editButton.type = 'button';
    editButton.textContent = '编辑';
    editButton.addEventListener('click', () => openModal(token));
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'delete';
    deleteButton.textContent = '删除';
    deleteButton.addEventListener('click', () => deleteToken(token));
    actions.append(editButton, deleteButton);
    codeArea.append(codeButton, actions);
    card.append(details, codeArea);
    elements.tokenList.appendChild(card);
  });
}

async function refreshVisibleCodes() {
  const renderId = state.renderId;
  const sessionId = state.sessionId;
  const mode = state.mode;
  const tokens = filteredTokens();
  if (!tokens.length) return false;

  const codeElements = [...activeTokenList().querySelectorAll(
    mode === 'list' ? '.quick-token-code' : '.token-code'
  )];
  if (codeElements.length !== tokens.length) return false;

  const timestamp = Date.now();
  const timeStep = Math.floor(timestamp / 1000 / TOTP.INTERVAL);
  const codes = await Promise.all(tokens.map(token => TOTP.now(token.secret, timestamp)));
  if (sessionId !== state.sessionId || mode !== state.mode) return false;
  if (renderId !== state.renderId) return true;
  if (timeStep !== Math.floor(Date.now() / 1000 / TOTP.INTERVAL)) return refreshVisibleCodes();

  const expiring = TOTP.remaining() <= 5;
  codeElements.forEach((element, index) => {
    element.textContent = codes[index] || '------';
    element.classList.toggle('danger', expiring);
  });
  return true;
}

async function renderQuickTokens(tokens, renderId, sessionId) {
  if (!tokens.length) {
    if (renderId !== state.renderId || sessionId !== state.sessionId) return;
    elements.quickTokenList.innerHTML = '<div class="quick-list-empty"><strong>没有 MFA 密钥</strong><span>请通过 xzmfa 在主页中新建密钥</span></div>';
    return;
  }
  const codes = await Promise.all(tokens.map(token => TOTP.now(token.secret)));
  if (renderId !== state.renderId || sessionId !== state.sessionId || state.mode !== 'list') return;
  elements.quickTokenList.replaceChildren();
  const expiring = TOTP.remaining() <= 5;
  tokens.forEach((token, index) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'quick-token';
    item.style.animationDelay = `${Math.min(index * 35, 280)}ms`;
    item.title = '点击复制验证码';

    item.appendChild(createLogo(token));

    const details = document.createElement('span');
    details.className = 'quick-token-details';
    const name = document.createElement('strong');
    name.className = 'quick-token-name';
    name.textContent = token.issuer || token.account || '未命名';
    const account = document.createElement('span');
    account.className = 'quick-token-account';
    account.textContent = token.account || token.issuer || 'MFA 动态验证码';
    details.append(name, account);

    const codeArea = document.createElement('span');
    codeArea.className = 'quick-code-area';
    const code = document.createElement('strong');
    code.className = `quick-token-code${expiring ? ' danger' : ''}`;
    code.textContent = codes[index] || '------';
    const copyHint = document.createElement('small');
    copyHint.textContent = '点击复制';
    codeArea.append(code, copyHint);
    item.append(details, codeArea);
    item.addEventListener('click', () => copyCode(token));
    elements.quickTokenList.appendChild(item);
  });
}

async function copyCode(token) {
  const code = await TOTP.now(token.secret);
  if (!code) {
    showToast('Secret 无效，无法生成验证码');
    return;
  }
  if (window.xzMfa.copyText(code)) showToast(`已复制 ${code}`);
}

function renderLogoPreview() {
  const url = elements.logoUrl.value.trim();
  elements.logoPreview.replaceChildren();
  if (url) {
    const image = document.createElement('img');
    image.alt = '';
    image.src = url;
    image.addEventListener('error', () => {
      elements.logoPreview.textContent = (elements.issuer.value || elements.account.value || 'M').charAt(0).toUpperCase();
    }, { once: true });
    elements.logoPreview.appendChild(image);
  } else {
    elements.logoPreview.textContent = (elements.issuer.value || elements.account.value || 'M').charAt(0).toUpperCase();
  }
}

function openModal(token = null) {
  state.modalSessionId += 1;
  state.uploading = false;
  setBusy(elements.saveButton, false);
  setBusy(elements.uploadButton, false);
  state.editingToken = token;
  elements.modalTitle.textContent = token ? '编辑密钥' : '新建密钥';
  elements.secretField.classList.toggle('hidden', Boolean(token));
  elements.secret.value = '';
  elements.account.value = token ? token.account || '' : '';
  elements.issuer.value = token ? token.issuer || '' : '';
  elements.matchKey.value = token ? token.system_match_key || '' : '';
  elements.logoUrl.value = token ? token.logo_url || '' : '';
  elements.tokenError.textContent = '';
  elements.modal.classList.remove('hidden');
  renderLogoPreview();
  (token ? elements.account : elements.secret).focus();
}

function closeModal() {
  if (state.uploading || elements.saveButton.disabled) return;
  state.modalSessionId += 1;
  elements.modal.classList.add('hidden');
  elements.logoFile.value = '';
  state.editingToken = null;
}

async function saveToken(event) {
  event.preventDefault();
  const modalSessionId = state.modalSessionId;
  const editingToken = state.editingToken;
  const secret = TOTP.normalizeSecret(elements.secret.value);
  const account = elements.account.value.trim();
  const issuer = elements.issuer.value.trim();
  const logoUrl = elements.logoUrl.value.trim();
  const matchKey = elements.matchKey.value.trim();
  elements.tokenError.textContent = '';

  if (!editingToken && !TOTP.isValidSecret(secret)) {
    elements.tokenError.textContent = '请输入有效的 Base32 Secret（仅支持 A-Z、2-7）';
    return;
  }
  if (!account) {
    elements.tokenError.textContent = '请输入账号';
    return;
  }

  setBusy(elements.saveButton, true, '保存中...');
  try {
    if (!editingToken && !await TOTP.now(secret)) {
      throw new Error('Secret 长度或格式无效，无法生成验证码');
    }
    if (modalSessionId !== state.modalSessionId) return;

    const token = editingToken
      ? { ...editingToken, account, issuer, logo_url: logoUrl, system_match_key: matchKey }
      : { secret, account, issuer, logo_url: logoUrl, system_match_key: matchKey };
    const result = editingToken
      ? await window.xzMfa.editToken(token)
      : await window.xzMfa.addToken(token);
    if (modalSessionId !== state.modalSessionId) return;
    if (result.code !== 0) throw new Error(result.msg || '保存失败');
    elements.modal.classList.add('hidden');
    state.editingToken = null;
    showToast('保存成功');
    if (editingToken) {
      state.tokens = state.tokens.map(item => item._id === editingToken._id ? token : item);
      window.xzMfa.saveCachedTokens(state.tokens);
      await renderTokens();
    } else {
      await loadTokens();
    }
  } catch (error) {
    if (modalSessionId !== state.modalSessionId) return;
    elements.tokenError.textContent = getErrorMessage(error, '保存失败，请重试');
  } finally {
    if (modalSessionId === state.modalSessionId) setBusy(elements.saveButton, false);
  }
}

async function deleteToken(token) {
  if (!confirm(`确定删除「${token.account || token.issuer || '未命名'}」？`)) return;
  try {
    const result = await window.xzMfa.deleteToken(token);
    if (result.code !== 0) throw new Error(result.msg || '删除失败');
    showToast('已删除');
    state.tokens = state.tokens.filter(item => item._id !== token._id);
    window.xzMfa.saveCachedTokens(state.tokens);
    await renderTokens();
  } catch (error) {
    showToast(getErrorMessage(error, '删除失败，请重试'));
  }
}

async function uploadLogo() {
  const file = elements.logoFile.files[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    elements.tokenError.textContent = '请选择图片文件';
    return;
  }
  const modalSessionId = state.modalSessionId;
  state.uploading = true;
  setBusy(elements.uploadButton, true, '上传中...');
  elements.saveButton.disabled = true;
  elements.tokenError.textContent = '';
  try {
    const result = await window.xzMfa.uploadPic({
      name: file.name,
      type: file.type,
      buffer: await file.arrayBuffer()
    });
    if (modalSessionId !== state.modalSessionId) return;
    if (result.code !== 0 || !result.obj || !result.obj.url) throw new Error(result.msg || '上传失败');
    elements.logoUrl.value = result.obj.url;
    renderLogoPreview();
    showToast('图片上传成功');
  } catch (error) {
    if (modalSessionId !== state.modalSessionId) return;
    elements.tokenError.textContent = getErrorMessage(error, '图片上传失败');
  } finally {
    if (modalSessionId !== state.modalSessionId) return;
    state.uploading = false;
    elements.logoFile.value = '';
    setBusy(elements.uploadButton, false);
    elements.saveButton.disabled = false;
  }
}

document.querySelectorAll('.auth-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.auth-tab').forEach(item => item.classList.toggle('active', item === tab));
    document.querySelectorAll('.auth-form').forEach(form => form.classList.toggle('active', form.id === `${tab.dataset.tab}-form`));
    elements.authError.textContent = '';
  });
});

document.getElementById('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  const loginName = document.getElementById('login-name').value.trim();
  const password = document.getElementById('login-password').value;
  if (!loginName || !password) {
    elements.authError.textContent = '请输入账号和密码';
    return;
  }
  setBusy(button, true, '登录中...');
  elements.authError.textContent = '';
  try {
    const result = await window.xzMfa.login(loginName, password);
    if (result.code !== 0) throw new Error(result.msg || '账号或密码错误');
    state.sessionId += 1;
    showVault();
    await loadTokens();
  } catch (error) {
    elements.authError.textContent = getErrorMessage(error, '登录失败，请检查网络');
  } finally {
    setBusy(button, false);
  }
});

document.getElementById('register-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  const loginName = document.getElementById('register-name').value.trim();
  const password = document.getElementById('register-password').value;
  const userName = document.getElementById('register-display-name').value.trim();
  if (loginName.length < 6 || loginName.length > 18) {
    elements.authError.textContent = '账号长度应为 6-18 位';
    return;
  }
  if (password.length < 6 || !/[a-z]/i.test(password) || !/\d/.test(password)) {
    elements.authError.textContent = '密码至少 6 位，且必须包含字母和数字';
    return;
  }
  setBusy(button, true, '注册中...');
  elements.authError.textContent = '';
  try {
    const result = await window.xzMfa.register(loginName, password, userName);
    if (result.code !== 0) throw new Error(result.msg || '注册失败');
    const loginResult = await window.xzMfa.login(loginName, password);
    if (loginResult.code !== 0) throw new Error('注册成功，请切换到登录页手动登录');
    state.sessionId += 1;
    showVault();
    await loadTokens();
  } catch (error) {
    elements.authError.textContent = getErrorMessage(error, '注册失败，请检查网络');
  } finally {
    setBusy(button, false);
  }
});

document.getElementById('logout-button').addEventListener('click', () => {
  if (!confirm('确定退出当前账号？')) return;
  window.xzMfa.logout();
  showAuth();
});
document.getElementById('refresh-button').addEventListener('click', loadTokens);
document.getElementById('add-button').addEventListener('click', () => openModal());
elements.searchInput.addEventListener('input', renderTokens);
document.getElementById('token-form').addEventListener('submit', saveToken);
document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-cancel').addEventListener('click', closeModal);
elements.modal.addEventListener('click', event => { if (event.target === elements.modal) closeModal(); });
elements.logoUrl.addEventListener('input', renderLogoPreview);
elements.account.addEventListener('input', renderLogoPreview);
elements.issuer.addEventListener('input', renderLogoPreview);
elements.uploadButton.addEventListener('click', () => elements.logoFile.click());
elements.logoFile.addEventListener('change', uploadLogo);
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !elements.modal.classList.contains('hidden')) closeModal(); });

setInterval(() => {
  const remaining = TOTP.remaining();
  elements.countdown.textContent = remaining;
  elements.quickCountdown.textContent = remaining;
  elements.quickProgressBar.style.transform = `scaleX(${remaining / TOTP.INTERVAL})`;
  elements.quickProgressBar.classList.toggle('warning', remaining <= 10 && remaining > 5);
  elements.quickProgressBar.classList.toggle('danger', remaining <= 5);
  const timerCard = elements.countdown.closest('.timer-card');
  timerCard.classList.toggle('warning', remaining <= 15 && remaining > 5);
  timerCard.classList.toggle('danger', remaining <= 5);
  const timeStep = Math.floor(Date.now() / 1000 / TOTP.INTERVAL);
  if (state.hasCachedList && timeStep !== state.lastTimeStep &&
      (!elements.vaultView.classList.contains('hidden') || !elements.listView.classList.contains('hidden'))) {
    state.lastTimeStep = timeStep;
    refreshVisibleCodes().then(updated => {
      if (!updated) renderTokens();
    });
  }
}, 1000);

function enterPlugin(action) {
  if (action && action.code === 'mfa-list') {
    showQuickList();
    return;
  }
  if (window.xzMfa && window.xzMfa.hasToken()) {
    showVault();
    showCachedTokens();
  } else {
    showAuth();
  }
}

utools.onPluginEnter(enterPlugin);
