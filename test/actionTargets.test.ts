import { describe, expect, it } from 'vitest';
import { embeddedTargets } from '../src/core/actionTargets';
import { assess } from '../src/core/assessment';
import { findContentIssues } from '../src/core/content';
import { buildReport } from '../src/core/headers';
import { readMail } from '../src/core/readMail';

function action(subject: string, label: string, url: string) {
  const findings = findContentIssues({
    subject, bodyText: null, attachmentNames: [],
    bodyHtml: `<a href="${url}">${label}</a><a href="https://footer.example">Impressum</a>`,
  }, {
    fromName: '', fromAddress: null, fromDomain: 'mail.example', signedBySender: true,
    hasReplyHeaders: false, recipientAddresses: [],
  });
  return findings.find(f => f.code === 'external-brand-action');
}

describe('lookalike action domains', () => {
  it.each([
    ['DHL', 'Zur Zahlung', 'paket.dh1.de'],
    ['DHL', 'Jetzt bezahlen', 'dһl.de'], // Cyrillic shha
    ['BahnBonus', 'Punkte einlösen', 'bаhn.de'], // Cyrillic a
    ['BahnBonus', 'Punkte sichern', 'bahnbonuѕ.de'],
    ['BahnBonus', 'Punkte sichern', 'login.bahn.de.example'],
    ['N26', 'Zum Kundenportal', 'n26.com.login.example'],
    ['Easybank', '2FA aktivieren', 'eаsybank.at'],
  ])('recognizes %s on %s at %s without requiring urgency or an amount', (brand, label, name) => {
    const host = new URL('https://' + name).hostname;
    for (const spelling of [host, name]) {
      const finding = action(brand, label, 'https://' + spelling);
      expect(finding?.params).toEqual({ brand, action: label, host });
      expect(assess([finding!])).toMatchObject({ level: 'many-signs', phishingSigns: true });
    }
  });

  it.each([
    ['DHL', 'Zur Zahlung', 'https://shop.example/'],
    ['DHL', 'Zur Zahlung', 'https://bücher.example/'],
    ['DHL', 'Zur Zahlung', 'https://dh1.dhl.de/'],
    ['DHL', 'Kontakt', 'https://dh1.example/'],
    ['Ihr Warenkorb', 'Zur Zahlung', 'https://dh1.example/'],
    ['Versand mit https://dhl.de', 'Zur Zahlung', 'https://dh1.example/'],
    ['BahnBonus', 'Punkte sichern', 'https://click.news.example/?url=https://bahn.de/'],
    ['BahnBonus', 'Punkte sichern', 'https://bahn.deutschland.example/'],
  ])('requires matching context for %s / %s / %s', (subject, label, url) => {
    expect(action(subject, label, url)).toBeUndefined();
  });
});

describe('offline action destinations', () => {
  const bahn = (url: string) => action('BahnBonus-Punkte verfallen bald', 'Punkte einlösen', url);
  it.each([
    'https://go.bahn.de/go?target=https://outside.example/pay',
    'https://go.bahn.de/?x=1&amp;redirect_url=%2F%2Foutside.example%2F',
    '//go.bahn.de/?URL=https%253A%252F%252Foutside.example',
    'https://go.bahn.de/?url=https://bahn.de&amp;url=https://outside.example/',
    'https://go.bahn.de/?url=https://bahn.de/?next=https://outside.example/',
    'https://go.bahn.de/?target=https://bahn.de@outside.example:443/?token=private',
  ])('reports only the outer and embedded hosts for %s', url => {
    expect(bahn(url)?.params).toEqual({
      brand: 'BahnBonus', action: 'Punkte einlösen', via: 'go.bahn.de', host: 'outside.example',
    });
  });

  it('does not trust an arbitrary link because it names a real destination', () => {
    expect(bahn('https://outside.example/?url=https://bahn.de/')?.params?.host).toBe('outside.example');
  });

  it('finds a lookalike behind a tracking link in a complete EML', async () => {
    const raw = [
      'From: Paket <service@info.example>', 'Subject: DHL', 'MIME-Version: 1.0',
      'Content-Type: text/html; charset=utf-8', '',
      '<a href="https://track.example/?url=https%3A%2F%2Fdh1.de%2Fpay"><img src="cid:test" alt="Zur Zahlung"></a>',
    ].join('\r\n');
    const report = await readMail('test.eml', new TextEncoder().encode(raw).buffer);
    expect(report.findings).toContainEqual({
      code: 'external-brand-action', severity: 'warning',
      params: { brand: 'DHL', action: 'Zur Zahlung', via: 'track.example', host: 'dh1.de' },
    });
  });

  it.each([
    'url=https://konto.bahn.de./',
    'redirect=https://deutschebahn.com/?target=https://bahnbonus.de',
    'url=https://münchen.bahn.de/',
    'logo=https://outside.example/&amp;utm_source=https://outside.example',
    'redirect_uri=https://partner.example/',
    'url=/points?next=https://outside.example/',
    'url=javascript:alert(1)',
    'url=https%253A%252F%252Finvalid%ZZ',
    'url=https://[bad',
    'url=//',
    'url=https://bahn.de/#?url=https://outside.example',
  ])('ignores normal or malformed parameters %s', query => {
    expect(bahn('https://bahn.de/go?' + query)).toBeUndefined();
  });

  it('limits depth, total targets and input length', () => {
    const hosts = (query: string) => [...embeddedTargets(new URL('https://bahn.de/?' + query))].map(url => url.hostname);
    expect(hosts('url=https://a.example/?url=https://b.example/?url=https://c.example/?url=https://d.example/'))
      .toEqual(['a.example', 'b.example', 'c.example']);
    expect(hosts('url=https://a.example/&'.repeat(20))).toHaveLength(8);
    expect(hosts('url=https://outside.example/' + 'a'.repeat(8192))).toEqual([]);
  });
});

describe('destinations independent of the brand', () => {
  function check(href: string, label: string) {
    return buildReport('From: service@sender.example\nTo: reader@inbox.example\nMessage-ID: <a@sender.example>', {
      bodyHtml: `<a href="${href}">${label}</a>`,
    }).findings;
  }

  it.each([
    ['https://site.pages.dev/form.html', true],
    ['https://site.web.app/login.HTM?token=private', true],
    ['https://docs.google.com/document/abc', false],
    ['https://site.pages.dev/logo.png', false],
    ['https://shop.example/login.html', false],
  ])('checks hosted HTML behind two redirects for %s', (target, warn) => {
    const url = 'https://click.example/?to=' + encodeURIComponent('https://ads.example/?url=' + encodeURIComponent(target));
    const finding = check(url, 'Weiter').find(f => f.code === 'link-public-host');
    expect(finding?.params).toEqual(warn ? { host: new URL(target).hostname } : undefined);
  });

  it.each([
    ['https://form.example/login?email=reader%40inbox.example', true],
    ['https://form.example/login?email=other%40inbox.example', false],
    ['https://auth.sender.example/login?email=reader%40inbox.example', false],
    ['https://portal.inbox.example/login?email=reader%40inbox.example', false],
    ['https://form.example/?next=https://sender.example/?email=reader%40inbox.example', false],
  ])('checks the exact recipient on the same account target for %s', (target, warn) => {
    const url = 'https://click.sender.example/?target=' + encodeURIComponent(target);
    const finding = check(url, 'Validate Account').find(f => f.code === 'credential-request');
    expect(finding?.params).toEqual(warn ? { recipientActionHost: 'form.example' } : undefined);
    expect(check(url, 'Unsubscribe').some(f => f.code === 'credential-request')).toBe(false);
  });
});
