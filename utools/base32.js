const Base32 = (() => {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  function decode(input) {
    const normalized = input.toUpperCase().replace(/\s+/g, '').replace(/=+$/, '');
    if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) throw new Error('Invalid Base32 secret');
    let bits = 0;
    let value = 0;
    const output = [];
    for (const character of normalized) {
      value = (value << 5) | charset.indexOf(character);
      bits += 5;
      if (bits >= 8) {
        output.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return new Uint8Array(output);
  }

  return { decode };
})();
