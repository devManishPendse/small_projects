// Client-side image preparation: validate, then downscale big photos with <canvas> before upload.
export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_DIMENSION = 1600;
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const RECOMPRESS_ABOVE = 3.5 * 1024 * 1024; // keep uploads comfortably below Claude's 5 MB image limit

const typeOf = (file) => {
  if (OK_TYPES.includes(file.type)) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext] || '';
};

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch { /* fall through to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * @returns {Promise<{blob: Blob, name: string, width: number, height: number, downscaled: boolean, originalBytes: number}>}
 * Throws an Error with a user-facing message when the file is not usable.
 */
export async function prepareImage(file) {
  const type = typeOf(file);
  if (!type) throw new Error(`"${file.name}" is not a JPG, PNG or WebP image.`);
  if (file.size > MAX_BYTES) throw new Error(`"${file.name}" is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 8 MB per image.`);
  if (file.size === 0) throw new Error(`"${file.name}" is empty.`);

  let bitmap;
  try {
    bitmap = await decode(file);
  } catch {
    throw new Error(`"${file.name}" could not be read as an image.`);
  }
  const { width, height } = bitmap;
  const longest = Math.max(width, height);

  // Small enough already: send the original bytes untouched (also keeps demo-mode matching stable).
  if (longest <= MAX_DIMENSION && file.size <= RECOMPRESS_ABOVE) {
    bitmap.close?.();
    return { blob: file, name: file.name, width, height, downscaled: false, originalBytes: file.size };
  }

  const scale = Math.min(1, MAX_DIMENSION / longest);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // flatten transparency (PNG) onto white
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  if (!blob) throw new Error(`"${file.name}" could not be resized.`);
  const base = file.name.replace(/\.[^.]+$/, '') || 'receipt';
  return { blob, name: `${base}.jpg`, width: w, height: h, downscaled: true, originalBytes: file.size };
}

export const fmtBytes = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
