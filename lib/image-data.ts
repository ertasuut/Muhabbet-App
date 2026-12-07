'use client'

// Profil fotoğrafı, profil banner'ı, sunucu simgesi, sunucu banner'ı ve rol rozeti için ortak görsel
// hazırlama yardımcıları. Görseller Cloud Storage'a değil, küçültülüp Firestore belgesine gömülen bir
// data URL (base64) olarak saklanır. Bunun nedeni: Şubat 2026'dan itibaren Cloud Storage for Firebase,
// ücretsiz kullanımda bile Blaze (ödemeli) plana geçmeyi zorunlu kılıyor. Bu yöntem projeyi Spark
// (ücretsiz) planda tutar; bedeli küçük/orta çözünürlüklü görsellerle sınırlı kalmaktır.

export type ImageSlot = 'avatar' | 'userBanner' | 'serverIcon' | 'serverBanner' | 'roleIcon'

const SPECS: Record<ImageSlot, { w: number; h: number; q: number }> = {
  avatar: { w: 192, h: 192, q: 0.85 },
  userBanner: { w: 960, h: 240, q: 0.72 },
  serverIcon: { w: 192, h: 192, q: 0.85 },
  serverBanner: { w: 960, h: 240, q: 0.72 },
  roleIcon: { w: 64, h: 64, q: 0.85 },
}

const MAX_SOURCE_BYTES = 10 * 1024 * 1024
// Firestore belgeleri en fazla 1 MiB tutabilir; görseli bunun güvenle altında kalacak şekilde küçültürüz.
const MAX_DATA_URL_CHARS = 220_000

export function assertImageFile(file: File) {
  if (!file.type.startsWith('image/')) throw new Error('Yalnızca resim dosyası seçebilirsin (PNG, JPG, WEBP).')
  if (file.size > MAX_SOURCE_BYTES) throw new Error('Dosya çok büyük. En fazla 10 MB seçebilirsin.')
}

async function toCroppedCanvas(file: File, targetW: number, targetH: number): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) throw new Error('Görsel okunamadı. Başka bir dosya dene.')
  const targetRatio = targetW / targetH
  const srcRatio = bitmap.width / bitmap.height
  let sx = 0
  let sy = 0
  let sw = bitmap.width
  let sh = bitmap.height
  if (srcRatio > targetRatio) {
    sw = Math.round(sh * targetRatio)
    sx = Math.round((bitmap.width - sw) / 2)
  } else {
    sh = Math.round(sw / targetRatio)
    sy = Math.round((bitmap.height - sh) / 2)
  }
  const canvas = document.createElement('canvas')
  canvas.width = targetW
  canvas.height = targetH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Görsel işlenemedi.')
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, targetW, targetH)
  bitmap.close?.()
  return canvas
}

/** Görseli hedef orana kırpıp küçültür ve Firestore belgesine gömülecek bir data URL'e çevirir. */
export async function prepareImageDataUrl(file: File, slot: ImageSlot): Promise<string> {
  assertImageFile(file)
  const { w, h, q } = SPECS[slot]
  const canvas = await toCroppedCanvas(file, w, h)
  let quality = q
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = canvas.toDataURL('image/jpeg', quality)
    if (url.length <= MAX_DATA_URL_CHARS || quality <= 0.3) return url
    quality = Math.max(0.3, quality - 0.15)
  }
  throw new Error('Görsel küçültüldükten sonra bile çok büyük kaldı. Daha basit bir görsel dene.')
}
