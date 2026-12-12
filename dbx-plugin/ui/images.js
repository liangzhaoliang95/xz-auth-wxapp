async function imageCanvas(file, maxEdge, background) {
  if (!file.size || (file.type && !file.type.startsWith('image/'))) throw new Error('请选择有效的图片');
  if (file.size > 20 * 1024 * 1024) throw new Error('图片不能超过 20 MB');

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error('无法读取图片，请换一张图片重试'); });

    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function parseTOTPImage(file) {
  const canvas = await imageCanvas(file, 2400, '#fff');
  const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const qr = jsQR(pixels.data, pixels.width, pixels.height);
  if (!qr) throw new Error('未识别到二维码，请使用清晰、完整的截图');
  if (!/^otpauth:/i.test(qr.data.trim())) throw new Error('二维码中没有 TOTP 密钥');
  return TOTP.parse(qr.data);
}
