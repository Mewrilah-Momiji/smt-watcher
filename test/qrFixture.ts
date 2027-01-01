import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import qrcode from 'qrcode-generator';

export function qrImage(value: string, format: 'png' | 'jpeg' = 'png', scale = 5): Buffer {
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  const size = (qr.getModuleCount() + 8) * scale;
  const data = Buffer.alloc(size * size * 4, 255);
  for (let y = 0; y < qr.getModuleCount(); y++) {
    for (let x = 0; x < qr.getModuleCount(); x++) {
      if (!qr.isDark(y, x)) continue;
      for (let i = 0; i < scale; i++) {
        const start = ((y + 4) * scale + i) * size + (x + 4) * scale;
        for (let j = 0; j < scale; j++) data.writeUInt32BE(255, (start + j) * 4);
      }
    }
  }
  const image = { width: size, height: size, data };
  return format === 'jpeg' ? jpeg.encode(image, 90).data : PNG.sync.write(Object.assign(new PNG(), image));
}

export function qrEmail(images: Buffer[], html = '<img src="cid:test">'): Buffer {
  return Buffer.from([
    'From: Shop <support@shop.example>', 'To: user@recipient.example', 'Subject: Details',
    'Message-ID: <001@shop.example>', 'MIME-Version: 1.0', 'Content-Type: multipart/related; boundary="image-test"', '',
    '--image-test', 'Content-Type: text/html; charset=utf-8', '', html,
    ...images.flatMap((image, i) => [
      '--image-test', 'Content-Type: image/' + (image[0] === 255 ? 'jpeg' : 'png'),
      'Content-Transfer-Encoding: base64', 'Content-ID: <test' + (i || '') + '>', '',
      image.toString('base64'),
    ]),
    '--image-test--', '',
  ].join('\r\n'));
}
