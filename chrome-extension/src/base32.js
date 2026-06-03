/**
 * Base32 编解码（标准 RFC 4648 字符集：A-Z, 2-7）
 */
const Base32 = (() => {
  const CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  function decode(input) {
    input = input.toUpperCase().replace(/=+$/, '');
    let bits = 0;
    let value = 0;
    let output = '';
    for (let i = 0; i < input.length; i++) {
      const idx = CHARSET.indexOf(input[i]);
      if (idx === -1) throw new Error(`Invalid Base32 character: ${input[i]}`);
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        output += String.fromCharCode((value >>> (bits - 8)) & 0xFF);
        bits -= 8;
      }
    }
    return output;
  }

  return { decode };
})();
