import { describe, expect, it } from 'vitest';
import { assess } from '../src/core/assessment';
import type { Finding, FindingCode } from '../src/core/findings';
import type { PatternKind } from '../src/core/fraudPattern';
import { buildReport } from '../src/core/headers';
import { LANGS, messagesFor } from '../src/i18n';

function finding(code: FindingCode, params?: Record<string, string>): Finding {
  return { code, severity: 'warning', params };
}

function mail(subject: string, bodyText: string, bodyHtml = '', domain = 'shop.example') {
  const headers = [`From: Service <info@${domain}>`, 'To: user@recipient.example', 'Subject: ' + subject,
    'Message-ID: <001@shop.example>', 'Date: Mon, 02 Nov 2026 10:00:00 +0100'].join('\r\n');
  return assess(buildReport(headers, { bodyText, bodyHtml }).findings);
}

describe('possible fraud and spam patterns', () => {
  const examples: [PatternKind, Finding[]][] = [
    ['vehicle', [finding('vehicle-catalogue')]],
    ['liquidation', [finding('liquidation-offer'), finding('reply-to-freemail')]],
    ['delivery', [finding('external-brand-action', { brand: 'DHL', host: 'pay.example', action: 'Zur Zahlung' })]],
    ['points', [finding('external-brand-action', { brand: 'BahnBonus', host: 'pay.example', action: 'Punkte einlösen' })]],
    ['account', [finding('credential-request', { recipientActionHost: 'verify.example' })]],
    ['payment', [finding('credential-request', { rejectedPaymentHost: 'pay.example' })]],
    ['callback', [finding('credential-request', { callbackBrand: 'PayPal' })]],
    ['extortion', [finding('extortion-threat')]],
    ['recovery', [finding('crypto-recovery'), finding('reply-freemail-in-body', { address: 'service@example.org' })]],
    ['advance', [finding('windfall-promise'), finding('reply-to-freemail')]],
    ['gift', [finding('gift-shipping-fee')]],
    ['app', [finding('app-sideload')]],
    ['dating', [finding('dating-promotion', { sender: 'gmail.com', service: 'Example', host: 'ads.example' })]],
  ];

  it.each(examples)('explains %s with only the relevant evidence in every language', (kind, evidence) => {
    const findings = [finding('spf-failed'), ...evidence];
    const assessment = assess(findings);
    expect(assessment.pattern).toEqual({ kind, evidence });
    expect(assess([...findings].reverse()).pattern).toEqual({ kind, evidence });
    expect(assessment.reasons).toEqual(findings);
    for (const lang of LANGS) {
      const m = messagesFor(lang);
      expect(m.patternTitle.trim(), lang).not.toBe('');
      expect(m.patterns[kind].trim(), lang).not.toBe('');
    }
  });

  it('does not label news about a large sum as an advance-fee scam', () => {
    const newsletter = mail('Lottery news', 'The lottery jackpot reached 3 million dollars.');
    expect(newsletter.reasons.some(f => f.code === 'windfall-promise')).toBe(true);
    expect(newsletter.pattern).toBeUndefined();
    expect(mail('Lottery', 'Lottery prize of 3 million dollars. Reply to winner@gmail.com.').pattern?.kind).toBe('advance');
  });

  it('distinguishes a vehicle lure from a dealer catalogue and an ordinary legal notice', () => {
    const subject = 'Aktualisierter Fahrzeugbestand';
    const contact = 'Bei Interesse wenden Sie sich bitte an uns.';
    expect(mail(subject, contact + ' Rechtsanwalt').pattern?.kind).toBe('vehicle');
    expect(mail(subject, contact + ' Besichtigung im Autohaus möglich.').pattern).toBeUndefined();
    expect(mail('Ihr Vorgang', contact + ' Rechtsanwalt').pattern).toBeUndefined();
  });

  it('keeps dating spam separate from phishing and genuine invitations', () => {
    const button = '<a href="https://ads.example/">Chatte jetzt</a>';
    expect(mail('Eine neue Bekanntschaft', 'Triff Singles', button, 'gmail.com')).toMatchObject({
      level: 'many-signs', phishingSigns: false, pattern: { kind: 'dating' },
    });
    expect(mail('Neue Bekanntschaft', 'Triff Singles', button, 'dating.example').pattern).toBeUndefined();
    expect(mail('Kundenservice', 'Frage zur Bestellung', button, 'gmail.com').pattern).toBeUndefined();
  });

  it.each([
    ['DHL', 'Nachzahlung 2,99 EUR für die Zustellung', 'Zur Zahlung', 'dhl.de', 'delivery'],
    ['BahnBonus', 'Punkte verfallen bald', 'Punkte einlösen', 'bahn.de', 'points'],
    ['N26', 'Bitte Identität bestätigen', 'Zum Kundenportal', 'n26.com', 'account'],
    ['Easybank', '2FA', '2FA aktivieren', 'easybank.at', 'account'],
  ])('uses the specific action for %s and checks the destination', (subject, body, label, own, kind) => {
    const check = (host: string) => mail(subject, body, `<a href="https://${host}">${label}</a>`);
    expect(check(own + '.example').pattern?.kind).toBe(kind);
    expect(check(own).pattern).toBeUndefined();
  });

  it('leaves broad, conflicting and routine findings unclassified', () => {
    for (const findings of [
      [finding('spf-failed'), finding('risky-attachment')],
      [finding('liquidation-offer')], [finding('crypto-recovery')],
      [finding('credential-request'), finding('dkim-failed')],
      [finding('credential-request', { signedOwnLink: 'yes' }), finding('link-ip-host')],
      [finding('extortion-threat'), finding('gift-shipping-fee')],
    ]) expect(assess(findings).pattern).toBeUndefined();
    const credential = finding('credential-request');
    const host = finding('link-ip-host', { host: '203.0.113.8' });
    expect(assess([credential, host]).pattern).toEqual({ kind: 'account', evidence: [credential, host] });
  });
});
