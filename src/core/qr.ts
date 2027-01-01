import jsQR from 'jsqr';
import PostalMime from 'postal-mime';
import { qrLinkFindings } from './content';
import type { HeaderReport } from './headers';
import { attributeOf } from './htmlActions';
import { isMailImage } from './mailImages';

export interface QrResult {
  checked: number;
  skipped: number;
  skips: { small: number; limit: number; invalid: number };
  codes: number;
  hosts: string[];
}

type Format = 'png' | 'jpeg';
export type ImageDecoder = (bytes: Uint8Array, format: Format) => Promise<{
  data: Uint8ClampedArray; width: number; height: number;
}>;

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PIXELS = 2_000_000;
const MAX_IMAGES = 12;

// Check dimensions before allocating a bitmap. Names and declared MIME types are untrusted.
function imageSize(bytes: Uint8Array): { format: Format; width: number; height: number } | null {
  if (bytes.length < 24 || bytes.length > MAX_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && view.getUint32(12) === 0x49484452) {
    return { format: 'png', width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (view.getUint16(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < bytes.length;) {
    if (bytes[i++] !== 0xff) break;
    while (bytes[i] === 0xff) i++;
    const marker = bytes[i++];
    if (marker === 0xda || marker === 0xd9 || i + 7 > bytes.length) break;
    const length = view.getUint16(i);
    if (length < 2 || i + length > bytes.length) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { format: 'jpeg', width: view.getUint16(i + 5), height: view.getUint16(i + 3) };
    }
    i += length;
  }
  return null;
}

const browserDecode: ImageDecoder = async (bytes, format) => {
  const image = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/' + format }));
  try {
    const { width, height } = image;
    if (width * height > MAX_PIXELS) throw new Error('Image too large');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height);
    canvas.width = canvas.height = 0;
    return pixels;
  } finally {
    image.close();
  }
};

interface ImageSource {
  size: number;
  read: () => Uint8Array;
}

function* inlineImages(html: string): Iterable<ImageSource> {
  for (const [tag] of html.matchAll(/<img\s[^<>]*>/gi)) {
    const src = attributeOf(tag, 'src')?.trim();
    if (!src || !/^data:image\/(?:png|jpe?g);base64,/i.test(src)) continue;
    const payload = src.slice(src.indexOf(',') + 1);
    yield { size: payload.length * 0.75, read: () => Uint8Array.from(atob(payload), ch => ch.charCodeAt(0)) };
  }
}

// Reparse only on demand so the normal result does not retain extra image buffers.
async function* images(fileName: string, data: ArrayBuffer): AsyncIterable<ImageSource> {
  if (/\.msg$/i.test(fileName)) {
    const { MsgReaderClass, msgHtml } = await import('./readMsg');
    const reader = new MsgReaderClass(data);
    const file = reader.getFileData();
    for (const a of file.attachments ?? []) {
      if (!isMailImage(a.attachMimeTag, a.fileName ?? a.name)) continue;
      yield { size: a.contentLength ?? 0, read: () => reader.getAttachment(a).content };
    }
    yield* inlineImages(msgHtml(file) ?? '');
  } else {
    const mail = await PostalMime.parse(data);
    for (const a of mail.attachments) {
      if (!isMailImage(a.mimeType, a.filename) || typeof a.content === 'string') continue;
      const bytes = a.content instanceof Uint8Array ? a.content : new Uint8Array(a.content);
      yield { size: bytes.length, read: () => bytes };
    }
    yield* inlineImages(mail.html ?? '');
  }
}

/** Never open or store a QR payload. Tickets, payment instructions and plain text are not links. */
export async function scanReportQr(report: HeaderReport, fileName: string, data: ArrayBuffer, decode = browserDecode): Promise<void> {
  if (report.qr) return;
  const skips = { small: 0, limit: 0, invalid: 0 };
  const result: QrResult = { checked: 0, skipped: 0, skips, codes: 0, hosts: [] };
  const urls: URL[] = [];
  let pixels = 6_000_000;
  let attempts = 0;
  let inspected = 0;
  for await (const source of images(fileName, data)) {
    if (++inspected > 64 || source.size > MAX_BYTES || attempts >= MAX_IMAGES || pixels <= 0) {
      skips.limit++;
      continue;
    }
    try {
      const bytes = source.read();
      const size = imageSize(bytes);
      if (!size || !size.width || !size.height) {
        skips.invalid++;
        continue;
      }
      if (size.width < 32 || size.height < 32) {
        skips.small++;
        continue;
      }
      if (size.width * size.height > Math.min(pixels, MAX_PIXELS)) {
        skips.limit++;
        continue;
      }
      pixels -= size.width * size.height;
      attempts++;
      const image = await decode(bytes, size.format);
      const qr = jsQR(image.data, image.width, image.height);
      result.checked++;
      if (!qr) continue;
      result.codes++;
      const value = qr.data.trim();
      if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[\s\\]/.test(value) || !URL.canParse(value)) continue;
      urls.push(new URL(value));
    } catch {
      skips.invalid++;
    }
  }
  result.skipped = skips.small + skips.limit + skips.invalid;
  result.hosts = [...new Set(urls.map(url => url.hostname.replace(/\.$/, '')))];
  for (const finding of qrLinkFindings(urls)) {
    if (!report.findings.some(existing => existing.code === finding.code)) report.findings.push(finding);
  }
  report.qr = result;
}
