// 与现有客户端兼容的 RFC 6238 配置：SHA-1、6 位验证码、30 秒周期。
const TOTP = (() => {
  const interval = 30;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  function normalize(secret) {
    const value = secret.toUpperCase().replace(/\s+/g, '').replace(/=+$/, '');
    if (!/^[A-Z2-7]{2,}$/.test(value)) throw new Error('请输入有效的 Base32 密钥');
    return value;
  }

  async function importKey(secret) {
    const value = normalize(secret);
    const bytes = new Uint8Array(Math.floor(value.length * 5 / 8));
    let buffer = 0;
    let bits = 0;
    let index = 0;
    for (const char of value) {
      buffer = (buffer << 5) | alphabet.indexOf(char);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes[index++] = buffer >>> bits;
      }
    }
    return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  }

  function step(now = Date.now()) {
    return Math.floor(now / 1000 / interval);
  }

  async function code(key, counter) {
    const buffer = new DataView(new ArrayBuffer(8));
    buffer.setBigUint64(0, BigInt(counter));
    const signature = new DataView(await crypto.subtle.sign('HMAC', key, buffer));
    const offset = signature.getUint8(signature.byteLength - 1) & 15;
    const value = signature.getUint32(offset) & 0x7fffffff;
    return String(value % 1000000).padStart(6, '0');
  }

  function parse(value) {
    const text = value.trim();
    if (!/^otpauth:/i.test(text)) return { secret: normalize(text) };

    let uri;
    let label;
    try {
      uri = new URL(text);
      label = decodeURIComponent(uri.pathname.slice(1));
    } catch {
      throw new Error('otpauth 链接格式无效');
    }
    const params = uri.searchParams;
    if (uri.hostname !== 'totp' || (params.get('algorithm') || 'SHA1').toUpperCase() !== 'SHA1' ||
        (params.get('digits') || '6') !== '6' || (params.get('period') || '30') !== '30') {
      throw new Error('仅支持 SHA-1、6 位、30 秒周期的 TOTP 密钥');
    }
    const separator = label.indexOf(':');
    return {
      secret: normalize(params.get('secret') || ''),
      issuer: (params.get('issuer') || (separator < 0 ? '' : label.slice(0, separator))).trim(),
      account: label.slice(separator + 1).trim()
    };
  }

  return { interval, importKey, step, code, parse };
})();
