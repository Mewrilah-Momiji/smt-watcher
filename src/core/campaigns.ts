import { assess } from './assessment';
import { isSharedDestination } from './content';
import { baseDomain, parseAddress, type FindingCode } from './findings';
import type { HeaderReport } from './headers';
import { findPhoneCandidates } from './phones';
import { DOMAIN_PATTERN } from './sharedLists';

type Match = 'destination' | 'mailbox' | 'phone' | 'wallet';
export interface CampaignSignal {
  identity: string;
  match: Match;
  key: string;
  preview: string;
  phrases: Set<string>;
}

export interface Campaign {
  members: number[];
  match: Match;
  preview: string;
}

// Use the message body, not the subject, sender name, links or changing references.
// Bound both the amount of text read and the work of comparing two messages.
function phrasesOf(body: string): Set<string> {
  const text = body.normalize('NFKC').toLowerCase()
    .replace(/(?:https?:\/\/|www\.)\S+|[^\s@]+@\S+|\b[a-z0-9]{24,}\b/giu, ' ');
  const words = (text.match(/\p{L}{2,}/gu) ?? []).slice(0, 160);
  const phrases = new Set<string>();
  for (let i = 2; i < words.length; i++) phrases.add(words.slice(i - 2, i + 1).join(' '));
  return phrases;
}

function contact(report: HeaderReport, body: string): [Match, string, string] | undefined {
  const get = (code: FindingCode) => report.findings.find(f => f.code === code);
  if (get('extortion-threat')) {
    const wallet = body.match(/\b(?:bc1[a-z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})\b/)?.[0];
    if (wallet) return ['wallet', wallet, wallet.slice(0, 5) + '…' + wallet.slice(-4)];
  }
  const email = get('reply-freemail-in-body')?.params?.address
    ?? (get('reply-to-freemail') || get('reply-to-other-domain') ? parseAddress(report.replyTo)?.address : null);
  if (email?.includes('@')) return ['mailbox', email.toLowerCase(), '…@' + email.split('@').at(-1)];

  const number = findPhoneCandidates(body).find(phone => phone.hasContext)?.normalized;
  if (number) return ['phone', number, '…' + number.slice(-4)];

  // Prefer a specific action. A list of unrelated domains often includes the footer.
  const action = get('external-brand-action')?.params?.host ?? get('dating-promotion')?.params?.host
    ?? get('credential-request')?.params?.recipientActionHost ?? get('credential-request')?.params?.rejectedPaymentHost;
  const host = action ?? (report.linkDomains.length === 1 ? report.linkDomains[0] : undefined);
  // Registrable-domain extraction can reduce unrelated IPv4 addresses to the
  // same last two octets. Numeric targets cannot serve as domain evidence.
  if (!host || !DOMAIN_PATTERN.test(host) || /\.\d+$/.test(host) || isSharedDestination(host)) return;
  if (!action && (get('link-public-host') || get('link-shortener') || baseDomain(host) === baseDomain(parseAddress(report.from)?.domain ?? ''))) return;
  return ['destination', host, host];
}

/** Only prepare local grouping data for messages already showing independent signs. */
export function campaignSignal(report: HeaderReport): CampaignSignal | undefined {
  const { level, phishingSigns, pattern } = assess(report.findings);
  if (!pattern && !(level === 'many-signs' && phishingSigns)) return;
  if (!report.bodyText || /^(?:list-id|list-unsubscribe|in-reply-to|references|auto-submitted):/im.test(report.rawHeaders)) return;
  const body = report.bodyText.slice(0, 8192);
  const phrases = phrasesOf(body);
  if (phrases.size < 8) return;
  const target = contact(report, body);
  if (!target) return;
  const [match, key, preview] = target;
  const identity = report.messageId?.trim() || report.rawHeaders;
  if (!identity) return;
  return { identity, match, key, preview, phrases };
}

function similar(a: Set<string>, b: Set<string>): boolean {
  // At least two thirds of the union must occur in both texts.
  if (3 * Math.min(a.size, b.size) < 2 * Math.max(a.size, b.size)) return false;
  let common = 0;
  for (const phrase of a) if (b.has(phrase)) common++;
  return 3 * common >= 2 * (a.size + b.size - common);
}

/** Members refer only to positions in this batch. Never change an individual assessment. */
export function findCampaigns(signals: (CampaignSignal | undefined)[]): Campaign[] {
  const buckets = new Map<string, Campaign[]>();
  signals.forEach((signal, index) => {
    if (!signal) return;
    const key = signal.match + '/' + signal.key;
    const groups = buckets.get(key) ?? [];
    // Test every member so a bridging message cannot join two unrelated groups.
    const group = groups.find(g => g.members.every(i => similar(signals[i]!.phrases, signal.phrases)));
    if (group) group.members.push(index);
    else groups.push({ members: [index], match: signal.match, preview: signal.preview });
    buckets.set(key, groups);
  });
  return [...buckets.values()].flat()
    .filter(g => new Set(g.members.map(i => signals[i]!.identity)).size >= 2)
    .sort((a, b) => b.members.length - a.members.length || a.members[0] - b.members[0]);
}
