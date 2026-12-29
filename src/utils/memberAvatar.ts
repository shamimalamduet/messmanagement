/**
 * Extracts a clean display initial from a member name (skipping serial prefixes like "১. ").
 */
export function getMemberInitial(name: string): string {
  const cleaned = String(name || '')
    .replace(/^[০-৯0-9]+\s*[.)-]\s*/, '')
    .replace(/^(মো\.?|মোঃ|ড\.?|ডা\.?|ইঞ্জি\.?)\s*/i, '')
    .trim();
  if (!cleaned) return 'ব';
  return Array.from(cleaned)[0] || 'ব';
}

/**
 * Compresses and center-crops an uploaded image file into a compact square
 * JPEG data URL (~4-12 KB, capped well under 55 KB) suitable for Firestore sync
 * and offline/PNG rendering.
 */
export async function compressMemberAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('অনুগ্রহ করে একটি ছবি ফাইল নির্বাচন করুন।');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ছবি লোড করা যায়নি।'));
    el.src = dataUrl;
  });

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ক্যানভাস চালু করা যায়নি।');

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const side = Math.min(srcW, srcH);
  const sx = Math.max(0, Math.round((srcW - side) / 2));
  const sy = Math.max(0, Math.round((srcH - side) / 2));

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

  let out = canvas.toDataURL('image/jpeg', 0.72);
  if (out.length > 52000) {
    out = canvas.toDataURL('image/jpeg', 0.55);
  }
  if (out.length > 55000) {
    throw new Error('ছবিটি অনেক বড় হয়ে গেছে, অনুগ্রহ করে অন্য একটি ছোট ছবি দিন।');
  }
  return out;
}
