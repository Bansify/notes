// =============================================================================
// Image attachments, sized to fit.
//
// Notes sync as JSON, so an attachment is base64 in the payload: a 4 MB phone
// photo becomes ~5.5 MB of base64 and the push is rejected, which used to look
// like "sync is broken". Everything here exists to keep one attachment well
// under a megabyte before it ever reaches the note.
//
// The resize runs in the browser (canvas); the arithmetic is in `fitWithin` so
// it can be reasoned about without a DOM.
// =============================================================================

/** Ceiling for one attachment's data URL, in bytes of the encoded string. */
export const MAX_ATTACHMENT_BYTES = 900_000;

/** Longest edge after downscaling. Enough for a screenshot, small on the wire. */
export const MAX_EDGE = 1600;

/** JPEG quality ladder: try the best first, step down only if needed. */
const QUALITY_STEPS = [0.82, 0.7, 0.6, 0.5];

export interface PreparedAttachment {
  name: string;
  dataUrl: string;
  bytes: number;
  /** True when the image was re-encoded rather than stored as it arrived. */
  resized: boolean;
}

/**
 * The size an image should be drawn at so neither edge exceeds `maxEdge`.
 * Never upscales: a small image keeps its own dimensions.
 */
export function fitWithin(width: number, height: number, maxEdge = MAX_EDGE): { width: number; height: number } {
  const w = Math.max(1, Math.round(width || 1));
  const h = Math.max(1, Math.round(height || 1));
  const longest = Math.max(w, h);
  if (longest <= maxEdge) return { width: w, height: h };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Approximate byte length of a data URL's payload. */
export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return dataUrl.length;
  const payload = dataUrl.slice(comma + 1);
  // base64: 4 characters carry 3 bytes; padding shortens the last group.
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  return Math.floor((payload.length * 3) / 4) - padding;
}

/** A readable name for the toast when a file cannot be attached. */
export function attachmentError(fileName: string, bytes: number): string {
  const mb = (bytes / 1_000_000).toFixed(1);
  return `${fileName} is too large (${mb} MB) even after resizing. Try a smaller image.`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

async function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That file is not an image we can read.'));
    img.src = dataUrl;
  });
}

/**
 * Turns a picked file into an attachment small enough to sync.
 *
 * Images are drawn to a canvas at `fitWithin(...)` and re-encoded as JPEG,
 * walking down `QUALITY_STEPS` until the result fits. An image that still does
 * not fit throws, so the caller can say so before the note grows.
 */
export async function prepareImageAttachment(file: File): Promise<PreparedAttachment> {
  const original = await readAsDataUrl(file);
  const originalBytes = dataUrlBytes(original);

  // SVG can carry script and GIF may be animated; leave both alone unless small.
  const recompressible = /^image\/(jpeg|png|webp)$/i.test(file.type);
  if (!recompressible) {
    if (originalBytes <= MAX_ATTACHMENT_BYTES) {
      return { name: file.name, dataUrl: original, bytes: originalBytes, resized: false };
    }
    throw new Error(attachmentError(file.name, originalBytes));
  }

  if (originalBytes <= MAX_ATTACHMENT_BYTES) {
    return { name: file.name, dataUrl: original, bytes: originalBytes, resized: false };
  }

  const img = await loadImage(original);
  const target = fitWithin(img.naturalWidth, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(attachmentError(file.name, originalBytes));
  ctx.drawImage(img, 0, 0, target.width, target.height);

  for (const quality of QUALITY_STEPS) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const bytes = dataUrlBytes(dataUrl);
    if (bytes <= MAX_ATTACHMENT_BYTES) {
      const base = file.name.replace(/\.[^.]+$/, '');
      return { name: `${base}.jpg`, dataUrl, bytes, resized: true };
    }
  }
  throw new Error(attachmentError(file.name, originalBytes));
}
