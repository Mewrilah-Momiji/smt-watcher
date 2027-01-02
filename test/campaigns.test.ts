import { describe, expect, it } from 'vitest';
import { campaignSignal, findCampaigns, type CampaignSignal } from '../src/core/campaigns';
import { assess } from '../src/core/assessment';
import { buildReport, type HeaderReport } from '../src/core/headers';
import { LANGS, messagesFor } from '../src/i18n';

const pitch = 'Ihre DHL Sendung wartet auf die Zustellung. Zur erneuten Zustellung ist eine Nachzahlung von 2,99 EUR erforderlich. Bitte bestätigen Sie die Zahlung heute über den folgenden Link.';
function message(id: string, host = 'pickup.example', bodyText = pitch, headers = '') {
  return buildReport(`From: Service <info@sender.example>\nTo: user@recipient.example\nMessage-ID: <${id}@sender.example>\nSubject: Vorgang ${id}\n${headers}`, {
    bodyText,
    bodyHtml: `<a href="https://${host}/pay?ref=${id}">Zur Zahlung</a>`,
  });
}
const groups = (...reports: HeaderReport[]) => findCampaigns(reports.map(campaignSignal));

describe('local campaigns', () => {
  it('associates similar requests across senders without altering findings or scores', () => {
    const first = message('1');
    const second = { ...message('2', 'pickup.example', pitch.replace('heute', 'jetzt')), from: 'user@other.example' };
    const before = structuredClone([first, second]);
    expect(groups(first, second)).toEqual([{ members: [0, 1], match: 'destination', preview: 'pickup.example' }]);
    expect([first, second]).toEqual(before);
    expect(assess(first.findings)).toEqual(assess(before[0].findings));
    expect(groups(first)).toEqual([]);
    expect(groups(second)).toEqual([]);
  });

  it('does not use a duplicate, a subject, a target or boilerplate alone', () => {
    const first = message('1');
    expect(groups(first, structuredClone(first))).toEqual([]);
    expect(groups(first, message('1', 'pickup.example', pitch + ' Danke.'))).toEqual([]);
    expect(groups(first, message('2', 'different.example'))).toEqual([]);
    expect(groups(first, { ...message('2'), bodyText: 'Bitte melden Sie sich bei Ihrer Filiale und vereinbaren Sie einen Termin.' })).toEqual([]);
    expect(groups(first, { ...message('2'), findings: [] })).toEqual([]);
    expect(groups(first, { ...message('2'), bodyText: 'Hier klicken' })).toEqual([]);
    expect(groups(first, { ...message('2'), bodyText: 'Hier klicken '.repeat(400) })).toEqual([]);
    expect(groups(first, { ...first, messageId: null, rawHeaders: '' })).toEqual([]);
  });

  it.each(['click.sendgrid.net', 'news.list-manage.com', 'bit.ly', 'docs.google.com', 'group.pages.dev', 'files.s3.amazonaws.com'])(
    'does not treat a shared service at %s as a dedicated destination', host => {
      expect(groups(message('1', host), message('2', host))).toEqual([]);
    });

  it('does not equate unrelated IP addresses with the same last two octets', () => {
    const body = 'Your document is now available and you can read the complete statement at this address.';
    const one = message('1', '192.0.2.14', body);
    const two = message('2', '198.51.2.14', body);
    expect(assess(one.findings).level).toBe('many-signs');
    expect(groups(one, two)).toEqual([]);
  });

  it.each(['List-Unsubscribe: <mailto:leave@example.org>', 'List-Id: News <news.example.org>',
    'In-Reply-To: <first@shop.example>', 'References: <id@example.org>', 'Auto-Submitted: auto-replied'])(
    'keeps list messages, replies and automation out of related mail for %s', headers => {
      expect(groups(message('1'), message('2', 'pickup.example', pitch, headers))).toEqual([]);
    });

  it('requires an exact mailbox and masks the local part in the explanation', () => {
    const mail = (id: string, address: string) => message(id, 'pickup.example', pitch, 'Reply-To: ' + address);
    const first = mail('1', 'delivery@gmail.com');
    expect(groups(first, mail('2', 'other@gmail.com'))).toEqual([]);
    expect(groups(first, mail('2', 'delivery@gmail.com'))).toEqual([
      { members: [0, 1], match: 'mailbox', preview: '…@gmail.com' },
    ]);
  });

  it('normalizes international contact numbers but never groups by the displayed suffix', () => {
    const first = message('1', 'one.example', pitch + ' Call +1 202 555 0142');
    const second = message('2', 'two.example', pitch + ' Call 0012025550142');
    expect(groups(first, second)).toEqual([{ members: [0, 1], match: 'phone', preview: '…0142' }]);
    expect(groups(first, message('3', 'three.example', pitch + ' Call +1 212 555 0142'))).toEqual([]);
  });

  it('requires an extortion finding for a shared wallet and does not display the full address', () => {
    const wallet = 'bc1' + 'a'.repeat(36);
    const email = (id: string): HeaderReport => ({
      ...message(id), findings: [{ code: 'extortion-threat', severity: 'warning' }],
      bodyText: 'I recorded your device and demand a payment in Bitcoin to this wallet address ' + wallet,
    });
    expect(groups(email('1'), email('2'))).toEqual([{ members: [0, 1], match: 'wallet', preview: 'bc1aa…aaaa' }]);
    expect(groups(email('1'), { ...email('2'), findings: [] })).toEqual([]);
  });

  it('cannot merge two unrelated texts through a third one', () => {
    const signal = (start: number): CampaignSignal => ({
      identity: String(start), key: 'test', match: 'destination', preview: 'test',
      phrases: new Set(Array.from({ length: 10 }, (_, i) => String(i + start))),
    });
    // Adjacent sets overlap by 8/12, the outer sets by only 6/14.
    const campaigns = findCampaigns([signal(0), signal(2), signal(4)]);
    expect(campaigns.map(g => g.members)).toEqual([[0, 1]]);
  });

  it('bounds phrase counts and supports a full 200-message batch', () => {
    const signals = Array.from({ length: 200 }, (_, i) => campaignSignal(message(String(i))));
    expect(findCampaigns(signals)[0].members).toHaveLength(200);
    expect(signals[0]?.phrases.size).toBeLessThanOrEqual(158);
  });

  it('has captions for every signal in each language', () => {
    for (const lang of LANGS) {
      const campaign = messagesFor(lang).campaign;
      for (const text of Object.values(campaign)) expect(text.trim(), lang).not.toBe('');
    }
  });
});
