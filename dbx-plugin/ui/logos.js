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

function createLogo(mfa, title) {
  const tile = document.createElement('span');
  tile.className = 'entry-logo';
  tile.setAttribute('aria-hidden', 'true');
  tile.textContent = Array.from(title.trim().toUpperCase())[0] || '?';

  const saved = typeof mfa.logo_url === 'string' ? mfa.logo_url : '';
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
      if (localKey) URL.revokeObjectURL(url);
      if (tile.isConnected) tile.replaceChildren(img);
      resolve(true);
    };
    img.onerror = () => {
      if (localKey) URL.revokeObjectURL(url);
      resolve(false);
    };
    img.src = url;
  });

  void (async () => {
    if (saved.startsWith('https://oss.geekz.cn:81/pic/')) {
      try {
        const response = await host.invoke('xz-auth/logo', { connectionId, session, logoUrl: saved }, { timeoutMs: 14000 });
        if (typeof response.data === 'string' && tile.isConnected && await show(response.data)) return;
      } catch {
        // 保留预设或首字母。
      }
    }
    if (fallback) {
      try {
        const url = await host.readAssetUrl(`logos/${fallback}.png`);
        await show(url, fallback);
      } catch {
        // 保留首字母。
      }
    }
  })();
  return tile;
}
