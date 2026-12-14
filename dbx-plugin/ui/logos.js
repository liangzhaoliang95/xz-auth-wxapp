const logoAliases = {
  qanp: /威联通|qnap|qanp/i,
  aliyun: /阿里云|aliyun|alibaba cloud/i,
  github: /github/i,
  gitlab: /gitlab/i,
  google: /google|gmail/i,
  '1panel': /1panel|ipanel/i,
  istore: /istore/i,
  kodbox: /可道云|kodbox/i,
  kuboard: /kuboard/i,
  k8s: /kubernetes|\bk8s\b/i,
  minio: /minio/i,
  nexus: /\bnexus\b/i,
  dms: /\bdms\b/i,
  unraid: /unraid/i,
};

function isRemoteLogoURL(value) {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

function createLogo(mfa, title) {
  const tile = document.createElement('span');
  tile.className = 'entry-logo';
  tile.setAttribute('aria-hidden', 'true');
  tile.textContent = Array.from(title.trim().toUpperCase())[0] || '?';

  const saved = typeof mfa.logo_url === 'string' ? mfa.logo_url.trim() : '';
  const legacy = saved.match(/^(?:\.\.\/)*\.?\/?(?:static|res)\/logo\/([a-z0-9]+)\.png$/i)?.[1]?.toLowerCase();
  const preset = typeof mfa.system_match_key === 'string' ? mfa.system_match_key.toLowerCase() : '';
  const fallback = [legacy, preset === 'qnap' ? 'qanp' : preset]
    .find(key => Object.hasOwn(logoAliases, key)) ||
    Object.keys(logoAliases).find(key => logoAliases[key].test(`${mfa.issuer || ''} ${mfa.account || ''}`));

  const show = (url, localKey) => new Promise(resolve => {
    const img = new Image();
    img.alt = '';
    if (localKey) img.dataset.logo = localKey;
    img.onload = () => {
      if (tile.isConnected) tile.replaceChildren(img);
      resolve(true);
    };
    img.onerror = () => resolve(false);
    img.src = url;
  });

  void Promise.resolve().then(async () => {
    if (!tile.isConnected) return;
    if (isRemoteLogoURL(saved)) {
      try {
        const response = await host.invoke('xz-auth/logo', { connectionId, session, logoUrl: saved }, { timeoutMs: 14000 });
        if (typeof response?.data === 'string' && tile.isConnected && await show(response.data)) return;
      } catch {
        // 保留预设或首字母。
      }
    }
    if (fallback && tile.isConnected) {
      try {
        const { dataBase64 } = await host.readAsset(`logos/${fallback}.png`);
        if (tile.isConnected) await show(`data:image/png;base64,${dataBase64}`, fallback);
      } catch {
        // 保留首字母。
      }
    }
  });
  return tile;
}
