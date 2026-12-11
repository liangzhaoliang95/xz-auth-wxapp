const TOTP = (() => {
  const INTERVAL = 30;

  function counterBytes(counter) {
    const bytes = new Uint8Array(8);
    for (let index = 7; index >= 0; index -= 1) {
      bytes[index] = counter & 0xff;
      counter = Math.floor(counter / 256);
    }
    return bytes;
  }

  function normalizeSecret(secret) {
    return String(secret || '').toUpperCase().replace(/\s+/g, '').replace(/=+$/, '');
  }

  function isValidSecret(secret) {
    return /^[A-Z2-7]+$/.test(normalizeSecret(secret));
  }

  async function now(secret, timestamp = Date.now()) {
    try {
      const key = Base32.decode(normalizeSecret(secret));
      const counter = Math.floor(timestamp / 1000 / INTERVAL);
      const digest = await hmacSha1(key, counterBytes(counter));
      const offset = digest[digest.length - 1] & 0x0f;
      const binary = ((digest[offset] & 0x7f) << 24) |
        ((digest[offset + 1] & 0xff) << 16) |
        ((digest[offset + 2] & 0xff) << 8) |
        (digest[offset + 3] & 0xff);
      return String(binary % 1000000).padStart(6, '0');
    } catch {
      return null;
    }
  }

  function remaining() {
    return INTERVAL - (Math.floor(Date.now() / 1000) % INTERVAL);
  }

  return { INTERVAL, isValidSecret, normalizeSecret, now, remaining };
})();
