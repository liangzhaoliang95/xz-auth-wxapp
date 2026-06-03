/**
 * HMAC-SHA1 实现（浏览器原生 Web Crypto API）
 * 返回 Promise<string> - 字节字符串（与原 jsSHA BYTES 格式一致）
 */
async function hmacSha1Bytes(keyBytes, dataBytes) {
  const keyBuf = new Uint8Array(keyBytes.length);
  for (let i = 0; i < keyBytes.length; i++) {
    keyBuf[i] = keyBytes.charCodeAt(i);
  }
  const dataBuf = new Uint8Array(dataBytes.length);
  for (let i = 0; i < dataBytes.length; i++) {
    dataBuf[i] = dataBytes.charCodeAt(i);
  }
  const cryptoKey = await crypto.subtle.importKey(
    'raw', keyBuf, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, dataBuf);
  const arr = new Uint8Array(sig);
  let result = '';
  for (let i = 0; i < arr.length; i++) {
    result += String.fromCharCode(arr[i]);
  }
  return result;
}
