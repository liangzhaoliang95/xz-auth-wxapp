/**
 * TOTP 实现（RFC 6238，步长 30s，6 位，HMAC-SHA1）
 * 依赖 Base32 和 hmacSha1Bytes（需先加载 base32.js 和 hmac.js）
 */
const TOTP = (() => {
  const INTERVAL = 30;
  const DIGITS = 6;

  // 检查 secret 合法性（Base32 字符集不含 0/1/8/9）
  function isValidSecret(secret) {
    return !/[0189]/.test(secret.toUpperCase());
  }

  // 当前时间步长
  function timecode() {
    return Math.floor(Date.now() / 1000 / INTERVAL);
  }

  // 整数转 8 字节大端序字节串
  function intToByteString(n) {
    const result = new Array(8).fill('\x00');
    let i = 7;
    while (n > 0) {
      result[i--] = String.fromCharCode(n & 0xFF);
      n = Math.floor(n / 256);
    }
    return result.join('');
  }

  // 左补零至指定长度
  function zeroPad(s, n) {
    while (s.length < n) s = '0' + s;
    return s;
  }

  // 生成验证码（异步，因 Web Crypto 是异步的）
  async function generate(secret) {
    const keyBytes = Base32.decode(secret.toUpperCase());
    const timeBytes = intToByteString(timecode());
    const hmac = await hmacSha1Bytes(keyBytes, timeBytes);
    const offset = hmac.charCodeAt(hmac.length - 1) & 0x0F;
    const code =
      ((hmac.charCodeAt(offset) & 0x7F) << 24) |
      ((hmac.charCodeAt(offset + 1) & 0xFF) << 16) |
      ((hmac.charCodeAt(offset + 2) & 0xFF) << 8) |
       (hmac.charCodeAt(offset + 3) & 0xFF);
    return zeroPad((code % Math.pow(10, DIGITS)).toString(), DIGITS);
  }

  // 生成验证码，secret 非法时返回 null
  async function now(secret) {
    if (!secret || !isValidSecret(secret)) return null;
    try {
      return await generate(secret);
    } catch (e) {
      return null;
    }
  }

  // 当前步长内已过去的秒数（用于倒计时）
  function secondsElapsed() {
    return Math.floor(Date.now() / 1000) % INTERVAL;
  }

  return { now, isValidSecret, secondsElapsed, INTERVAL };
})();
