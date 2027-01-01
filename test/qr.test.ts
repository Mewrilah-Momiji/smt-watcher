import { describe, expect, it, vi } from 'vitest';
import { buildMsg } from '../e2e/msgFixture';
import { assess } from '../src/core/assessment';
import { scanReportQr } from '../src/core/qr';
import { readMail } from '../src/core/readMail';
import { decodeMailImage } from './decodeMailImage';
import { qrEmail, qrImage } from './qrFixture';

const bytes = (data: Buffer) => Uint8Array.from(data).buffer;
const scan = (images: Buffer[], html?: string) => readMail('test.eml', bytes(qrEmail(images, html)), decodeMailImage);

describe('optional local QR analysis', () => {
  it.each(['png', 'jpeg'] as const)('checks a %s only on demand and keeps the address private', async format => {
    const data = bytes(qrEmail([qrImage('https://203.0.113.8/pay?token=private', format)]));
    const report = await readMail('test.eml', data);
    expect(report.qrAvailable).toBe(true);
    expect(report.qr).toBeUndefined();
    expect(assess(report.findings).phishingSigns).toBe(false);
    await scanReportQr(report, 'test.eml', data, decodeMailImage);
    expect(report.qr).toMatchObject({ checked: 1, skipped: 0, codes: 1, hosts: ['203.0.113.8'] });
    expect(assess(report.findings)).toMatchObject({ level: 'many-signs', phishingSigns: true });
    expect(report.linkDomains).toEqual([]);
    expect(JSON.stringify(report)).not.toContain('token=private');
  });

  it.each(['BCD\n002\n1\nSCT\nBANKDEFF\nExample', 'TICKET:123456', 'hello https://bit.ly/abc',
    'javascript:alert(1)', 'https://tickets.example/123', 'mailto:test@example.org', 'https://[broken'])(
    'does not escalate for %s', async value => {
      const email = qrEmail([qrImage(value)]);
      const before = await readMail('test.eml', bytes(email));
      const after = await readMail('test.eml', bytes(email), decodeMailImage);
      expect(after.qr?.codes).toBe(1);
      expect(after.findings).toEqual(before.findings);
    },
  );

  it('handles Outlook image attachments', async () => {
    const msg = buildMsg(qrImage('https://bit.ly/abc'));
    const report = await readMail('test.msg', bytes(msg), decodeMailImage);
    expect(report.qr).toMatchObject({ checked: 1, skipped: 0, codes: 1, hosts: ['bit.ly'] });
    expect(report.findings.some(f => f.code === 'link-shortener')).toBe(true);
  });

  it('checks data images without fetching remote images or opening the destination', async () => {
    const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
    try {
      const qr = qrImage('https://file.pages.dev/pay.html').toString('base64');
      const html = '<img src="https://remote.example/photo.png"><img src="data:image/png;base64,' + qr + '">';
      const report = await scan([], html);
      expect(report.qr?.hosts).toEqual(['file.pages.dev']);
      expect(report.findings.some(f => f.code === 'link-public-host')).toBe(true);
      expect((await scan([], '<img src="https://remote.example/photo.png">')).qrAvailable).toBeUndefined();
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });

  it('does not count the same warning twice', async () => {
    const qr = qrImage('https://bit.ly/abc');
    const report = await scan([qr, qr], '<a href="https://bit.ly/another">Details</a>');
    expect(report.qr).toMatchObject({ codes: 2, hosts: ['bit.ly'] });
    expect(report.findings.filter(f => f.code === 'link-shortener')).toHaveLength(1);
  });

  it('skips corrupt, truncated and oversized files without hiding a later code', async () => {
    const valid = qrImage('https://example.org/');
    const huge = Buffer.from(valid);
    huge.writeUInt32BE(50000, 16);
    const report = await scan([Buffer.alloc(10), valid.subarray(0, 40), huge, Buffer.alloc(2_097_153), valid]);
    expect(report.qr).toMatchObject({ checked: 1, skipped: 4, codes: 1, hosts: ['example.org'],
      skips: { small: 0, limit: 2, invalid: 2 } });
  });

  it('bounds work even with many attachments', async () => {
    const qr = qrImage('TICKET');
    expect((await scan(Array(15).fill(qr))).qr).toMatchObject({ checked: 12, skipped: 3 });
  });
});
