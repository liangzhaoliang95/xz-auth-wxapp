const $ = id => document.getElementById(id);
const host = window.dbxPlugin;
const editor = $('editor');
const deletion = $('deletion');
const items = $('items');
const logoUrlInput = $('logo-url');
let connectionId = '';
let session = '';
let rows = [];
let period = -1;
let hasList = false;
let busy = false;
let selected = null;
let editorLogoImage = '';
let logoPreviewTimer;
let drag = null;
let dropTarget = null;

function message(element, text, error = false) {
  element.textContent = text;
  element.hidden = !text;
  element.classList.toggle('error', Boolean(text && error));
}

function controls() {
  $('retry').disabled = busy;
  editor.querySelector('fieldset').disabled = busy;
  deletion.querySelector('fieldset').disabled = busy;
  $('refresh').disabled = busy;
  $('logout').disabled = busy;
  $('add').disabled = busy || !hasList;
  const sortable = hasList && visibleRows().length > 1 &&
    rows.every(({ mfa }) => typeof mfa._id === 'string' && /^[a-f\d]{24}$/i.test(mfa._id)) &&
    new Set(rows.map(({ mfa }) => mfa._id.toLowerCase())).size === rows.length;
  for (const row of rows) {
    row.edit.disabled = busy || !hasList || !row.mfa._id;
    row.remove.disabled = row.edit.disabled;
    row.handle.hidden = !sortable;
    row.handle.disabled = busy || !sortable || row.element.hidden;
  }
  if (drag?.row.handle.disabled) clearDrag();
}

async function run(work) {
  if (busy) return;
  busy = true;
  controls();
  try {
    await work();
  } finally {
    busy = false;
    controls();
  }
}

async function invoke(action, params = {}) {
  let response;
  try {
    response = await host.invoke('xz-auth/' + action, { ...params, connectionId, session }, { timeoutMs: 16000 });
  } catch {
    const error = new Error('无法连接 MFA 服务，请稍后重试');
    error.uncertain = true;
    throw error;
  }
  if (response.expired) {
    showReconnect('登录状态已过期，请重新连接');
    throw new Error('登录状态已过期');
  }
  if (response.error) {
    const error = new Error(response.error);
    error.uncertain = response.uncertain;
    throw error;
  }
  return response.data;
}

function setSession(next) {
  session = next;
  hasList = false;
  $('search').value = '';
  renderList([]);
  $('actions').hidden = !next;
  $('vault').hidden = !next;
  message($('vault-status'), '');
  if (!next) {
    if (editor.open) editor.close();
    if (deletion.open) deletion.close();
  }
  controls();
}

function showReconnect(text) {
  setSession('');
  message($('startup'), text, true);
  $('retry').hidden = !connectionId;
}

async function refresh() {
  message($('vault-status'), '正在同步密钥…');
  try {
    const records = await invoke('list');
    hasList = true;
    renderList(records);
    message($('vault-status'), '');
    return true;
  } catch (error) {
    if (session) {
      const text = hasList ? `刷新失败，仍可使用本地缓存。 ${error.message}` : error.message;
      message($('vault-status'), text, true);
    }
    return false;
  }
}

function button(text, action, className) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  if (className) element.className = className;
  element.addEventListener('click', action);
  return element;
}

function renderList(records) {
  clearDrag();
  rows = records.filter(mfa => mfa && typeof mfa === 'object' && !Array.isArray(mfa)).map(mfa => {
    const element = document.createElement('li');
    element.className = 'entry';
    const name = document.createElement('div');
    name.className = 'entry-name';
    const issuer = document.createElement('span');
    issuer.className = 'issuer';
    issuer.textContent = mfa.issuer || mfa.account || '未命名';
    name.append(issuer);
    if (mfa.issuer && mfa.account) {
      const account = document.createElement('span');
      account.className = 'muted';
      account.textContent = mfa.account;
      name.append(account);
    }
    const actions = document.createElement('div');
    actions.className = 'actions';
    const copy = button('··· ···', () => copyCode(row), 'code');
    copy.disabled = true;
    const edit = button('编辑', () => openEditor(mfa));
    const remove = button('删除', () => openDeletion(mfa));
    actions.append(edit, remove);
    const identity = document.createElement('div');
    identity.className = 'entry-identity';
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'sort-handle';
    handle.title = '拖动排序';
    handle.setAttribute('aria-label', `调整「${issuer.textContent}」的顺序`);
    handle.setAttribute('aria-describedby', 'sort-help');
    identity.append(handle, createLogo(mfa, issuer.textContent), name);
    element.append(identity, copy, actions);
    const key = TOTP.importKey(mfa.secret).catch(() => null);
    const row = { mfa, element, copy, edit, remove, handle, key };
    bindSortHandle(row);
    return row;
  });
  items.replaceChildren(...rows.map(row => row.element));
  $('search-field').hidden = !rows.length;
  filterList();
  period = -1;
  tick();
}

function filterList() {
  const query = $('search').value.trim().toLowerCase();
  let visible = 0;
  for (const { element, mfa } of rows) {
    element.hidden = !String(mfa.account || '').toLowerCase().includes(query) &&
      !String(mfa.issuer || '').toLowerCase().includes(query);
    if (!element.hidden) visible++;
  }
  $('empty').hidden = !hasList || visible > 0;
  $('empty').textContent = rows.length ? '没有匹配的账号或发行方。' : '还没有密钥，可以添加或从其他端同步。';
  controls();
}

function visibleRows() {
  return rows.filter(row => !row.element.hidden);
}

function highlightDropTarget(row) {
  if (row === dropTarget) return;
  dropTarget?.element.classList.remove('is-drop-target');
  dropTarget = row;
  dropTarget?.element.classList.add('is-drop-target');
}

function clearDrag() {
  if (!drag) return;
  const { row, pointerId, frame, preview } = drag;
  drag = null;
  cancelAnimationFrame(frame);
  preview?.remove();
  row.element.classList.remove('is-dragging');
  highlightDropTarget(null);
  if (row.handle.hasPointerCapture(pointerId)) row.handle.releasePointerCapture(pointerId);
}

function targetAt(x, y, source) {
  const element = document.elementFromPoint(x, y)?.closest('#items .entry');
  return rows.find(row => row.element === element && row !== source && !row.handle.disabled) || null;
}

function paintDrag() {
  if (!drag?.preview) return;
  const { x, y, offsetX, offsetY, row, preview } = drag;
  preview.style.transform = `translate3d(${x - offsetX}px, ${y - offsetY}px, 0)`;
  const edge = 48;
  if (y >= 0 && y < edge) window.scrollBy(0, -Math.ceil((edge - y) / 3));
  if (y <= window.innerHeight && y > window.innerHeight - edge) {
    window.scrollBy(0, Math.ceil((y - window.innerHeight + edge) / 3));
  }
  highlightDropTarget(targetAt(x, y, row));
  drag.frame = requestAnimationFrame(paintDrag);
}

function bindSortHandle(row) {
  row.handle.addEventListener('pointerdown', event => {
    if (drag || row.handle.disabled || !event.isPrimary || event.button !== 0) return;
    const bounds = row.element.getBoundingClientRect();
    drag = {
      row, pointerId: event.pointerId, bounds,
      x: event.clientX, y: event.clientY,
      offsetX: event.clientX - bounds.left, offsetY: event.clientY - bounds.top,
      preview: null, frame: 0
    };
    row.handle.setPointerCapture(event.pointerId);
  });
  row.handle.addEventListener('pointermove', event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (!drag.preview) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      const preview = row.element.cloneNode(true);
      preview.classList.add('drag-preview');
      preview.setAttribute('aria-hidden', 'true');
      preview.inert = true;
      preview.style.width = `${drag.bounds.width}px`;
      preview.style.height = `${drag.bounds.height}px`;
      preview.style.setProperty('--countdown-color', getComputedStyle(row.element).getPropertyValue('--countdown-color'));
      document.body.append(preview);
      row.element.classList.add('is-dragging');
      drag.preview = preview;
      drag.frame = requestAnimationFrame(paintDrag);
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  row.handle.addEventListener('pointerup', event => {
    if (drag?.pointerId !== event.pointerId) return;
    const target = drag.preview && targetAt(event.clientX, event.clientY, row);
    clearDrag();
    if (target) void reorder(row, target);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    row.handle.addEventListener(type, event => {
      if (drag?.pointerId === event.pointerId) clearDrag();
    });
  }
  row.handle.addEventListener('keydown', event => {
    const offset = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (drag || !offset || row.handle.disabled) return;
    event.preventDefault();
    const visible = visibleRows();
    const target = visible[visible.indexOf(row) + offset];
    if (target) void reorder(row, target, true);
  });
}

function updateOrder(order) {
  rows = order;
  items.append(...rows.map(row => row.element));
}

async function reorder(source, target, restoreFocus = false) {
  if (source === target || source.handle.disabled || target.handle.disabled) return;
  const before = rows;
  const visible = visibleRows();
  const from = visible.indexOf(source);
  const to = visible.indexOf(target);
  if (from < 0 || to < 0) return;
  visible.splice(from, 1);
  visible.splice(to, 0, source);
  let index = 0;
  const next = before.map(row => row.element.hidden ? row : visible[index++]);
  await run(async () => {
    updateOrder(next);
    message($('vault-status'), '正在保存顺序…');
    try {
      await invoke('sort', { tokenIds: next.map(row => row.mfa._id) });
      message($('vault-status'), '已保存顺序');
    } catch (error) {
      if (!session) return;
      updateOrder(before);
      if (!error.uncertain) {
        message($('vault-status'), error.message, true);
        return;
      }
      const synced = await refresh();
      if (session) {
        const status = synced ? '连接中断，已重新同步当前顺序' : '无法确认顺序，仍可使用本地缓存';
        message($('vault-status'), status, !synced);
      }
    }
  });
  if (restoreFocus) rows.find(row => row.mfa._id === source.mfa._id)?.handle.focus();
}

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !drag) return;
  event.preventDefault();
  clearDrag();
});

function tick() {
  if (!session) return;
  const now = Date.now();
  const remaining = TOTP.interval - Math.floor(now / 1000) % TOTP.interval;
  $('seconds').textContent = remaining;
  $('cycle-progress').setAttribute('stroke-dashoffset', TOTP.interval - remaining);
  $('vault').dataset.countdown = remaining <= 5 ? 'ending' : remaining <= 15 ? 'warning' : 'fresh';
  const step = TOTP.step(now);
  if (period === step) return;
  period = step;
  for (const row of rows) {
    row.copy.disabled = true;
    row.copy.textContent = '··· ···';
    void updateCode(row, step);
  }
}

async function updateCode(row, step) {
  const key = await row.key;
  const code = key ? await TOTP.code(key, step).catch(() => '') : '';
  if (period !== step || !row.element.isConnected) return;
  if (code) {
    const tail = document.createElement('span');
    tail.textContent = code.slice(3);
    row.copy.replaceChildren(code.slice(0, 3), tail);
  } else {
    row.copy.textContent = '密钥无效';
  }
  row.copy.disabled = !code;
  row.copy.title = code ? '点击复制验证码' : '无法生成验证码，请检查密钥';
  if (code) row.copy.setAttribute('aria-label', `复制验证码 ${code}，${row.mfa.account || row.mfa.issuer || '未命名'}`);
  else row.copy.removeAttribute('aria-label');
}

async function copyCode(row) {
  try {
    const key = await row.key;
    if (!key || !row.element.isConnected) return;
    if (!host.capabilities?.clipboardWrite) throw new Error();
    const step = TOTP.step();
    const code = await TOTP.code(key, step);
    if (!row.element.isConnected || step !== TOTP.step()) return;
    await host.copy(code);
    if (row.element.isConnected) message($('vault-status'), '已复制验证码');
  } catch {
    if (!row.element.isConnected) return;
    const range = document.createRange();
    range.selectNodeContents(row.copy);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    message($('vault-status'), '剪贴板不可用，请手动复制选中的验证码', true);
  }
}

function previewLogoURL(logoUrl) {
  const preview = $('logo-preview');
  preview.replaceChildren();
  if (!logoUrl && !selected) return;
  const issuer = $('issuer').value;
  const account = $('account').value;
  preview.append(createLogo({ ...selected, logo_url: logoUrl, issuer, account }, issuer || account || '未命名'));
}

function openEditor(mfa = null) {
  selected = mfa;
  $('editor-form').reset();
  $('editor-title').textContent = mfa ? '编辑密钥' : '添加密钥';
  $('secret-field').hidden = Boolean(mfa);
  $('account').value = mfa?.account || '';
  $('issuer').value = mfa?.issuer || '';
  clearTimeout(logoPreviewTimer);
  logoUrlInput.value = mfa?.logo_url || '';
  editorLogoImage = '';
  previewLogoURL(logoUrlInput.value.trim());
  $('logo-select').textContent = logoUrlInput.value ? '更换图片' : '选择图片';
  message($('editor-status'), '');
  message($('editor-error'), '');
  editor.showModal();
}

async function importQR(file) {
  if (!editor.open || selected) return;
  await run(async () => {
    message($('editor-error'), '');
    message($('editor-status'), '正在识别二维码…');
    try {
      const parsed = await parseTOTPImage(file);
      $('secret').value = parsed.secret;
      $('account').value = parsed.account;
      $('issuer').value = parsed.issuer;
      message($('editor-status'), '已识别二维码，请确认账号和发行方。');
    } catch (error) {
      message($('editor-status'), '');
      message($('editor-error'), error.message, true);
    }
  });
}

async function selectLogo(file) {
  await run(async () => {
    message($('editor-error'), '');
    message($('editor-status'), '');
    try {
      const canvas = await imageCanvas(file, 256);
      editorLogoImage = canvas.toDataURL('image/png');
      clearTimeout(logoPreviewTimer);
      logoUrlInput.value = '';
      const preview = document.createElement('span');
      preview.className = 'entry-logo';
      const image = new Image();
      image.alt = '';
      image.src = editorLogoImage;
      preview.append(image);
      $('logo-preview').replaceChildren(preview);
      $('logo-select').textContent = '更换图片';
      message($('editor-status'), '已选择本地图片，保存时上传。');
    } catch (error) {
      message($('editor-error'), error.message, true);
    }
  });
}

function openDeletion(mfa) {
  selected = mfa;
  $('deletion-message').textContent = `删除「${mfa.account || mfa.issuer || '未命名'}」？这会从 XZ Auth 账号中删除该密钥。`;
  message($('deletion-error'), '');
  deletion.showModal();
}

async function save(action, mfa, dialog, errorElement, success) {
  try {
    await invoke(action, { mfa });
  } catch (error) {
    if (!session) return;
    if (error.uncertain) {
      dialog.close();
      message($('vault-status'), '无法确认修改结果，请刷新列表核对', true);
      return;
    }
    message(errorElement, error.message, true);
    return;
  }
  dialog.close();
  if (action === 'delete' && hasList) {
    renderList(rows.filter(row => row.mfa._id !== mfa._id).map(row => row.mfa));
  } else if (action === 'edit' && hasList) {
    renderList(rows.map(row => row.mfa._id === mfa._id ? { ...row.mfa, ...mfa } : row.mfa));
  } else if (!await refresh()) {
    return;
  }
  message($('vault-status'), success);
}

function bindForm(id, submit) {
  const form = $(id);
  // 部分 DBX 开发宿主禁用了沙箱内的原生表单提交。
  form.querySelector('[data-submit]').addEventListener('click', submit);
  form.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.target.tagName !== 'INPUT') return;
    event.preventDefault();
    submit();
  });
  form.addEventListener('submit', event => event.preventDefault());
}

function bindImagePicker(buttonId, inputId, onSelect) {
  const input = $(inputId);
  $(buttonId).addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    if (file) void onSelect(file);
  });
}

$('refresh').addEventListener('click', () => void run(refresh));
$('logout').addEventListener('click', () => void run(async () => {
  try {
    await invoke('logout');
    showReconnect('已退出登录，可以使用已保存的账号重新连接');
  } catch (error) {
    if (session) message($('vault-status'), error.message, true);
  }
}));
$('search').addEventListener('input', filterList);
$('add').addEventListener('click', () => openEditor());
bindImagePicker('qr-import', 'qr-file', importQR);
bindImagePicker('logo-select', 'logo-file', selectLogo);
logoUrlInput.addEventListener('input', () => {
  editorLogoImage = '';
  clearTimeout(logoPreviewTimer);
  message($('editor-status'), '');
  message($('editor-error'), '');
  $('logo-preview').replaceChildren();
  const logoUrl = logoUrlInput.value.trim();
  $('logo-select').textContent = logoUrl ? '更换图片' : '选择图片';
  logoPreviewTimer = setTimeout(() => {
    if (editor.open) previewLogoURL(logoUrl);
  }, 350);
});

document.addEventListener('paste', event => {
  if (!editor.open || selected || !event.clipboardData) return;
  const image = Array.from(event.clipboardData.files).find(file => file.type.startsWith('image/'));
  if (!image) return;
  event.preventDefault();
  void importQR(image);
});

for (const dialog of [editor, deletion]) {
  dialog.querySelector('.cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    selected = null;
    dialog.querySelector('form').reset();
  });
}
editor.addEventListener('close', () => {
  if (editor.open) return;
  clearTimeout(logoPreviewTimer);
  editorLogoImage = '';
  $('logo-preview').replaceChildren();
});

bindForm('editor-form', () => {
  void run(async () => {
    const current = selected;
    let parsed = {};
    try {
      if (!current) parsed = TOTP.parse($('secret').value);
    } catch (error) {
      message($('editor-error'), error.message, true);
      return;
    }
    const account = $('account').value.trim() || parsed.account;
    const issuer = $('issuer').value.trim() || parsed.issuer || '';
    if (!account) {
      message($('editor-error'), '请输入账号', true);
      return;
    }
    let logoUrl = logoUrlInput.value.trim();
    if (logoUrl && logoUrl !== String(current?.logo_url || '').trim() && !isRemoteLogoURL(logoUrl)) {
      message($('editor-error'), '请输入有效的 HTTP 或 HTTPS 图片地址', true);
      return;
    }
    message($('editor-error'), '');
    if (editorLogoImage) {
      message($('editor-status'), '正在上传 Logo…');
      try {
        logoUrl = await invoke('upload-logo', { logoBase64: editorLogoImage.split(',')[1] });
        logoUrlInput.value = logoUrl;
        editorLogoImage = '';
      } catch (error) {
        if (session) message($('editor-error'), error.message, true);
        return;
      } finally {
        message($('editor-status'), '');
      }
    }
    const mfa = current
      ? { _id: current._id, logo_url: logoUrl, system_match_key: current.system_match_key, account, issuer }
      : { secret: parsed.secret, logo_url: logoUrl, system_match_key: '', account, issuer };
    await save(current ? 'edit' : 'add', mfa, editor, $('editor-error'), '已保存密钥');
  });
});

bindForm('deletion-form', () => {
  void run(async () => {
    message($('deletion-error'), '');
    await save('delete', { _id: selected._id }, deletion, $('deletion-error'), '已删除密钥');
  });
});

async function start(reconnect = false) {
  $('retry').hidden = true;
  message($('startup'), '正在连接 DBX…');
  try {
    if (!host) throw new Error();
    await host.ready;
    connectionId = host.context?.connectionId || '';
    if (!connectionId) {
      message($('startup'), '请从左侧连接树打开 MFA 连接。首次使用请选择「新建连接 → 插件 → XZ Auth MFA」。');
      return;
    }
    if (!globalThis.crypto?.subtle) {
      message($('startup'), '当前 DBX 环境无法生成验证码，请使用桌面客户端。', true);
      return;
    }
    if (reconnect) await host.reopenConnection(connectionId);
    const current = await invoke('status');
    if (!current) {
      showReconnect('当前连接需要登录，请重新连接');
      return;
    }
    message($('startup'), '');
    setSession(current);
    const cached = await invoke('cache');
    if (Array.isArray(cached)) {
      hasList = true;
      renderList(cached);
    } else {
      await refresh();
    }
  } catch {
    showReconnect('无法连接 XZ Auth，请检查网络及连接信息中的用户名和密码');
  }
}

$('retry').addEventListener('click', () => void run(() => start(true)));
window.setInterval(tick, 200);
document.addEventListener('visibilitychange', tick);
void run(start);
