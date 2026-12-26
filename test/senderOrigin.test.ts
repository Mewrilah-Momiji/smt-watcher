import { describe, expect, it } from 'vitest';
import { buildReport, parseReceived } from '../src/core/headers';
import { buildAbuseReport } from '../src/core/reporting';
import { findRecipientAddresses, findSenderOrigin, isPublicIp, redactHeaderBlock, redactRecipients } from '../src/core/senderOrigin';

const hop = (from: string, ip: string | null, by: string) => ({ from, ip, by, date: 'Sun, 01 Nov 2026 10:00:02 +0100' });

describe('parseReceived', () => {
  it('reads the IP from the "from" part only', () => {
    expect(parseReceived('from a.example by b.example [192.0.2.1]; Sun, 01 Nov 2026 10:00:02 +0100').ip).toBeNull();
  });

  it('reads IPs in parentheses and IPv6 addresses', () => {
    expect(parseReceived('from a.example (198.51.100.7) by b.example').ip).toBe('198.51.100.7');
    expect(parseReceived('from a.example (2001:db8::1) by b.example').ip).toBe('2001:db8::1');
    expect(parseReceived('from a.example ([IPv6:2001:db8::2]) by b.example').ip).toBe('2001:db8::2');
  });
});

describe('isPublicIp', () => {
  it.each(['10.0.0.1', '127.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.0.1', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', 'not-an-ip'])('rejects %s', (ip) => {
    expect(isPublicIp(ip)).toBe(false);
  });

  it.each(['198.51.100.7', '172.32.0.1', '2001:db8::1'])('accepts %s', (ip) => {
    expect(isPublicIp(ip)).toBe(true);
  });
});

describe('findSenderOrigin', () => {
  it('uses the outermost server of the receiving provider', () => {
    const origin = findSenderOrigin([
      hop('forged.example', '203.0.113.9', 'relay.spam.example'),
      hop('relay.spam.example', '198.51.100.7', 'mx.provider.example'),
      hop('mx.provider.example', '192.0.2.1', 'store.provider.example'),
    ]);
    expect(origin?.ip).toBe('198.51.100.7');
    expect(origin?.claimedName).toBe('relay.spam.example');
  });

  it('skips internal addresses', () => {
    const origin = findSenderOrigin([
      hop('sender.example', '198.51.100.7', 'mx.provider.example'),
      hop('mx.provider.example', '10.0.0.5', 'store.provider.example'),
    ]);
    expect(origin?.ip).toBe('198.51.100.7');
  });

  it('never trusts older entries from other domains', () => {
    expect(
      findSenderOrigin([
        hop('forged.example', '203.0.113.9', 'relay.spam.example'),
        hop('relay.spam.example', '10.0.0.1', 'mx.provider.example'),
      ]),
    ).toBeNull();
  });

  it('returns nothing without usable data', () => {
    expect(findSenderOrigin([])).toBeNull();
  });
});

const raw = [
  'Received: from mx.provider.example (mx.provider.example [10.0.0.5]) by store.provider.example for <hidden.bcc@provider.example>; Sun, 01 Nov 2026 10:00:05 +0100',
  'Received: from spam.example (spam.example [198.51.100.7]) by mx.provider.example; Sun, 01 Nov 2026 10:00:02 +0100',
  'Delivered-To: Max.Sample@provider.example',
  'From: Sender <offer@spam.example>',
  'To: "Max Sample" <max.sample@provider.example>',
  'Subject: Hello max.sample@provider.example',
].join('\r\n');

describe('recipient addresses', () => {
  it('finds addresses in recipient headers and Received lines', () => {
    const found = findRecipientAddresses([
      { name: 'To', value: 'A <a@x.example>, b@x.example' },
      { name: 'Received', value: 'from a by b for <c@x.example>; date' },
      { name: 'From', value: 'sender@spam.example' },
    ]);
    expect(found).toEqual(['a@x.example', 'b@x.example', 'c@x.example']);
  });

  it('redacts regardless of case and treats addresses literally', () => {
    expect(redactRecipients('To: MAX@X.example, maxax@x-example', ['max@x.example'])).toBe('To: [redacted], maxax@x-example');
  });
});

describe('buildAbuseReport', () => {
  const report = buildReport(raw);
  const origin = findSenderOrigin(report.received)!;
  const email = buildAbuseReport(report, origin);

  it('names the sending IP in UTC', () => {
    expect(origin.ip).toBe('198.51.100.7');
    expect(email.subject).toContain('198.51.100.7');
    expect(email.body).toContain('2026-11-01T09:00:02.000Z');
  });

  it('removes every recipient address, including hidden ones and in the subject', () => {
    expect(email.body.toLowerCase()).not.toContain('max.sample@provider.example');
    expect(email.body).not.toContain('hidden.bcc@provider.example');
    expect(email.body).toContain('[redacted]');
    expect(email.body).toContain('offer@spam.example');
  });

  it('names reported bodies only when told, without duplicates', () => {
    expect(email.body).not.toContain('also reported');
    const reported = buildAbuseReport(report, origin, ['Body A', 'Body B', 'Body A']).body;
    expect(reported).toContain('I have also reported this email to:\n- Body A\n- Body B');
    expect(reported.split('Body A').length).toBe(2);
  });

  it('removes the recipient name and folded recipient lines', () => {
    expect(email.body).not.toContain('Max Sample');
    expect(redactHeaderBlock('To: "Max Sample"\r\n\t<max@x.example>,\r\n\tOther Person <o@x.example>\r\nFrom: a@b.example', [])).toBe(
      'To: [redacted]\nFrom: a@b.example',
    );
  });

  it('blanks blind copies and forwarding headers and their addresses elsewhere', () => {
    const raw = [
      'Received: from mx.b.example by mx.x.example for <hidden@x.example>',
      'Bcc: Hidden Person <hidden@x.example>',
      'Resent-To: friend@y.example',
      'Resent-From: me@x.example',
      'X-Forwarded-To: other@z.example',
      'From: a@b.example',
    ].join('\r\n');
    const redacted = redactHeaderBlock(raw, []);
    for (const leak of ['hidden@', 'Hidden Person', 'friend@', 'me@x', 'other@']) expect(redacted).not.toContain(leak);
    expect(redacted).toContain('Bcc: [redacted]');
    expect(redacted).toContain('From: a@b.example');
  });
});

describe('origin issues', () => {
  const mail = (received: string, date: string) =>
    buildReport(
      [
        `Received: ${received}`,
        'From: Shop <news@shop.example>',
        'To: me@mine.example',
        'Subject: Hello',
        `Date: ${date}`,
        'Message-ID: <1@shop.example>',
      ].join('\r\n'),
    ).findings.map((finding) => finding.code);

  it('reads the reverse name in front of the IP address', () => {
    expect(parseReceived('from x.example (vm-1.bc.googleusercontent.com. [136.107.220.252]) by mx.mine.example').reverseName).toBe('vm-1.bc.googleusercontent.com');
    expect(parseReceived('from x.example ([136.107.220.252]) by mx.mine.example').reverseName).toBeNull();
    expect(parseReceived('from x.example (unknown [119.10.182.27]) by mx.mine.example').reverseName).toBeNull();
  });

  it('flags a rented cloud server that delivered the email itself', () => {
    const codes = mail('from shop.example (252.220.107.136.bc.googleusercontent.com [136.107.220.252]) by mx.mine.example; Mon, 9 Nov 2026 15:32:51 +0100 (CET)', 'Mon, 09 Nov 2026 14:32:50 +0000');
    expect(codes).toContain('sender-cloud-vm');
    expect(codes).not.toContain('date-in-future');
  });

  it.each(['vmi12345.contaboserver.net', 'ip-51-91-221.eu', 'ns3.ip-51-91-221.eu'])('flags %s', (host) => {
    expect(mail(`from a (${host} [198.51.100.7]) by mx.mine.example; Mon, 9 Nov 2026 15:00:00 +0100`, 'Mon, 9 Nov 2026 15:00:00 +0100')).toContain('sender-cloud-vm');
  });

  it.each(['static.1.2.3.4.clients.your-server.de', 'mail.example.cloudapp.azure.com', 'mail-ej1.googleusercontent.com.evil.example', 'mout.gmx.net'])('leaves %s alone', (host) => {
    expect(mail(`from a (${host} [198.51.100.7]) by mx.mine.example; Mon, 9 Nov 2026 15:00:00 +0100`, 'Mon, 9 Nov 2026 15:00:00 +0100')).not.toContain('sender-cloud-vm');
  });

  it('flags a date more than two hours after delivery', () => {
    const received = 'from a (unknown [119.10.182.27]) by mx.mine.example; Mon,  9 Nov 2026 11:31:36 +0100 (CET)';
    expect(mail(received, 'Mon, 9 Nov 2026 23:12:34 +0600')).toContain('date-in-future');
    expect(mail(received, 'Mon, 9 Nov 2026 13:20:00 +0100')).not.toContain('date-in-future');
    expect(mail(received, 'Mon, 9 Nov 2026 08:00:00 +0100')).not.toContain('date-in-future');
    expect(mail(received, 'not a date')).not.toContain('date-in-future');
  });

  it('trusts no forged entry from before the provider', () => {
    const report = buildReport(
      [
        'Received: from b (relay.example [198.51.100.7]) by mx.mine.example; Mon, 9 Nov 2026 15:00:00 +0100',
        'Received: from a (x.bc.googleusercontent.com [203.0.113.9]) by relay.example; Tue, 10 Nov 2026 15:00:00 +0100',
        'From: news@shop.example',
        'Date: Tue, 10 Nov 2026 15:00:00 +0100',
      ].join('\r\n'),
    );
    const codes = report.findings.map((finding) => finding.code);
    expect(codes).not.toContain('sender-cloud-vm');
    expect(codes).toContain('date-in-future');
  });
});

describe('delivery route signs', () => {
  const codes = (...received: string[]) =>
    buildReport([...received.map((value) => `Received: ${value}`), 'From: Shop <news@shop.example>', 'Date: Mon, 9 Nov 2026 15:00:00 +0100'].join('\r\n'))
      .findings.map((finding) => finding.code);
  const arrival = 'from a (mail.shop.example [198.51.100.7]) by mx.mine.example; Mon, 9 Nov 2026 15:00:00 +0100';

  it('flags an entry far older than the arrival', () => {
    expect(codes(arrival, 'from b by c; Wed, 15 May 2024 10:00:00 +0000')).toContain('old-route-entry');
    expect(codes(arrival, 'from b by c; Mon, 2 Nov 2026 10:00:00 +0000')).not.toContain('old-route-entry');
    expect(codes(arrival, 'from b by c; not a date')).not.toContain('old-route-entry');
  });

  it('flags a delivering server with a cheap ending', () => {
    expect(codes(arrival.replace('mail.shop.example', 'x.drogrido.sbs'))).toContain('server-cheap-ending');
    expect(codes(arrival.replace('from a ', 'from solardrift.help '))).toContain('server-cheap-ending');
    expect(codes(arrival)).not.toContain('server-cheap-ending');
  });

  it('counts the Etik public cloud as a rented server', () => {
    expect(codes(arrival.replace('mail.shop.example', '1-2-3-4.dc3-a.pub1.etik-cloud.com'))).toContain('sender-cloud-vm');
  });
});

describe('signs added on 2026-12-15', () => {
  const codes = (...extra: string[]) =>
    buildReport(['Received: from a (mail.shop.example [198.51.100.7]) by mx.mine.example; Mon, 14 Dec 2026 15:00:00 +0100', 'From: Shop <news@shop.example>', 'Date: Mon, 14 Dec 2026 15:00:00 +0100', ...extra].join('\r\n'))
      .findings.map((finding) => finding.code);

  it('counts Cloudzy as a rented server', () => {
    const raw = 'Received: from a (234.92.86.172.static.cloudzy.com [172.86.92.234]) by mx.mine.example; Mon, 14 Dec 2026 15:00:00 +0100\r\nFrom: Shop <news@shop.example>';
    expect(buildReport(raw).findings.map((finding) => finding.code)).toContain('sender-cloud-vm');
  });

  it('flags a home-made or random sending program', () => {
    expect(codes('X-Mailer: Python/3 BatchSender/1.0')).toContain('mass-mailer-script');
    expect(codes('X-Mailer: tjeywdjteswuhgj 42.44850.65997')).toContain('mass-mailer-script');
    expect(codes('X-Mailer: Microsoft Outlook 16.0')).not.toContain('mass-mailer-script');
    expect(codes('X-Mailer: Mozilla 5.0')).not.toContain('mass-mailer-script');
  });

  it('flags an email first written from another domain', () => {
    expect(codes('X-Google-Original-From: info@lkafsd.example')).toContain('relayed-other-sender');
    expect(codes('X-Google-Original-From: Team <team@shop.example>')).not.toContain('relayed-other-sender');
  });

  it('flags a sender under a subdomain of a free mail domain', () => {
    const raw = (from: string) => buildReport(`Received: from a by b; Mon, 14 Dec 2026 15:00:00 +0100\r\nFrom: x <${from}>`).findings.map((finding) => finding.code);
    expect(raw('8449786@zjfigkqvw.live.nl')).toContain('freemail-subdomain');
    expect(raw('someone@live.nl')).not.toContain('freemail-subdomain');
    expect(raw('someone@mailings.gmx.net')).not.toContain('freemail-subdomain');
  });

  it('flags a template field left in a header line', () => {
    expect(codes('Feedback-ID: campaign:{{apple.co.jp}}:mailer')).toContain('unfilled-placeholder');
    expect(codes('Feedback-ID: 42:3679898.3313631:MJ')).not.toContain('unfilled-placeholder');
  });
});

describe('Gmail emails resent by another server', () => {
  const google = [
    'Received: by 2002:a59:ad26:0:b0:660:2a77:3118 with SMTP id z6csp129209vqy; Tue, 22 Dec 2026 00:48:47 -0800 (PST)',
    'Received: from mail-sor-f41.google.com (mail-sor-f41.google.com. [209.85.220.41]) by mx.google.com with SMTPS id 5b1f for <stranger@gmail.com>; Tue, 22 Dec 2026 00:48:46 -0800 (PST)',
  ];
  const codes = ({ server = 'x.example (mail.cheap.example [198.51.100.7])', from = 'someone@gmail.com', returnPath = '<>', extra = [] as string[], inner = google } = {}) =>
    buildReport([`Return-Path: ${returnPath}`, `Received: from ${server} by mx.mine.example; Tue, 22 Dec 2026 09:52:15 +0100`, ...inner, `From: Offer <${from}>`, 'To: stranger@gmail.com', ...extra].join('\r\n'))
      .findings.map((finding) => finding.code);

  it('flags one that Google delivered to someone else first', () => {
    expect(codes()).toContain('gmail-resent');
  });

  it('leaves out normal forwarding, mailing lists, failure notices and direct Gmail emails', () => {
    expect(codes({ server: 'mail-ot1-f41.google.com (mail-ot1-f41.google.com [209.85.210.41])' })).not.toContain('gmail-resent');
    expect(codes({ returnPath: '<SRS0=ab=cd=gmail.com=someone@forwarder.example>' })).not.toContain('gmail-resent');
    expect(codes({ extra: ['List-Id: <dev.example.org>'] })).not.toContain('gmail-resent');
    expect(codes({ from: 'mailer-daemon@googlemail.com' })).not.toContain('gmail-resent');
    expect(codes({ inner: [] })).not.toContain('gmail-resent');
    expect(codes({ from: 'news@shop.example' })).not.toContain('gmail-resent');
  });
});

describe('Gmail addresses on emails that Gmail did not send', () => {
  const codes = ({ server = 'x.example (unknown [198.51.100.7])', from = 'someone@gmail.com', extra = [] as string[] } = {}) =>
    buildReport([`Received: from ${server} by mx.mine.example; Sat, 26 Dec 2026 01:31:00 +0100`, `From: Shop <${from}>`, 'To: me@mine.example', ...extra].join('\r\n'))
      .findings.map((finding) => finding.code);

  it('flags one from another server without a Gmail signature, even with a made-up Gmail entry', () => {
    expect(codes()).toContain('gmail-forged');
    expect(codes({ extra: ['Received: from abc ([127.0.0.1]) by mail.gmail.com (OpenSMTPD) with ESMTP id 1; Fri, 25 Dec 2026 20:30:26 -0400', 'List-Id: "Gmail" <digest.gmail.com>'] })).toContain('gmail-forged');
  });

  it('leaves out Google servers, forwarded emails with their signature, other senders and emails without a route', () => {
    expect(codes({ server: 'mail-ot1-f41.google.com (mail-ot1-f41.google.com [209.85.210.41])' })).not.toContain('gmail-forged');
    expect(codes({ extra: ['DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=gmail.com; s=20230601; b=abc'] })).not.toContain('gmail-forged');
    expect(codes({ from: 'someone@shop.example' })).not.toContain('gmail-forged');
    expect(buildReport('From: Someone <someone@gmail.com>\r\nTo: me@mine.example').findings.map((finding) => finding.code)).not.toContain('gmail-forged');
  });

  it('flags a read receipt in a mass mailing only', () => {
    const receipt = 'Disposition-Notification-To: someone@shop.example';
    expect(codes({ extra: [receipt, 'List-Unsubscribe: <https://shop.example/u>'] })).toContain('bulk-read-receipt');
    expect(codes({ extra: [receipt, 'Precedence: bulk'] })).toContain('bulk-read-receipt');
    expect(codes({ extra: [receipt] })).not.toContain('bulk-read-receipt');
    expect(codes({ extra: ['List-Unsubscribe: <https://shop.example/u>'] })).not.toContain('bulk-read-receipt');
  });
});
