import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import type { ImageDecoder } from '../src/core/qr';

// Node has no canvas. Keep these decoders out of the website and Thunderbird.
export const decodeMailImage: ImageDecoder = async (bytes, format) => {
  const image = format === 'jpeg'
    ? jpeg.decode(bytes, { useTArray: true, maxMemoryUsageInMB: 64, maxResolutionInMP: 2 })
    : PNG.sync.read(Buffer.from(bytes));
  const data = new Uint8ClampedArray(image.data);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 255) continue;
    const alpha = data[i + 3] / 255;
    for (let c = i; c < i + 3; c++) data[c] = data[c] * alpha + 255 * (1 - alpha);
    data[i + 3] = 255;
  }
  return { data, width: image.width, height: image.height };
};
