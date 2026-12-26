import { baseDomain, type Finding } from './findings';
import type { AuthResult } from './auth';
import type { Header, ReceivedHop } from './headers';

export interface SenderOrigin {
  ip: string;
  /** The name the sending server gave for itself. It can be forged. */
  claimedName: string | null;
  /** The name the receiving server found for the IP address. */
  reverseName: string | null;
  /** The timestamp recorded by the receiving server. */
  receivedAt: string | null;
}

export function isPublicIp(ip: string): boolean {
  if (ip.includes(':')) {
    const lower = ip.toLowerCase();
    return !(lower === '::1' || /^(fc|fd|fe[89ab])/.test(lower) || lower.startsWith('::ffff:'));
  }
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part) || part > 255)) return false;
  const [a, b] = parts;
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

const GOOGLE_HOST = /(?:^|\.)(?:google|googlemail|gmail)\.com$/i;

/**
 * A Gmail email that Google already delivered to someone else, and that another server then handed to the recipient with
 * an empty return path. Its Gmail signature stays valid, so the checks say nothing against it. Google's own forwarding
 * comes from Google's servers, and mailing lists and delivery failure notices are left out.
 * Measured on 2026-12-25: 17 of 741 private spam emails and 6 of 23 new ones, none of 1872 legitimate emails.
 */
export function findResentGmail(hops: ReceivedHop[], from: string | null, returnPath: string | null, isList: boolean): Finding[] {
  if (isList || !/^\s*<\s*>\s*$/.test(returnPath ?? '')) return [];
  if (!from || !/@(?:gmail|googlemail)\.com$/i.test(from) || /^(?:mailer-daemon|postmaster)@/i.test(from)) return [];
  const origin = findSenderOrigin(hops);
  if (!origin || !hops.slice(0, -1).some((hop) => hop.by?.toLowerCase() === 'mx.google.com')) return [];
  if (hops.at(-1)?.by && GOOGLE_HOST.test(hops.at(-1)!.by!)) return [];
  if (origin.reverseName && GOOGLE_HOST.test(origin.reverseName)) return [];
  return [{ code: 'gmail-resent', severity: 'warning', params: { host: origin.reverseName ?? origin.claimedName ?? origin.ip } }];
}

/**
 * A Gmail address on an email that another server handed over without any Gmail signature. Google signs every Gmail
 * email, and the signature stays when a mailbox forwards it. Entries of older servers do not count, as they can be forged.
 * Added on 2026-12-26 after a fake courier email: 1 of 741 private spam emails, none of 75 Gmail emails among 4404 legitimate
 * public ones. The 1872 private legitimate emails hold no Gmail sender, so they say nothing here. Keep the weight below 3.
 */
export function findForgedGmail(headers: Header[], hops: ReceivedHop[], from: string | null, dkim: AuthResult | null): Finding[] {
  if (!from || !/@(?:gmail|googlemail)\.com$/i.test(from)) return [];
  const origin = findSenderOrigin(hops);
  if (!origin || (origin.reverseName && GOOGLE_HOST.test(origin.reverseName))) return [];
  if (dkim?.result === 'pass' && !dkim.forgeable && dkim.domain && GOOGLE_HOST.test(dkim.domain)) return [];
  if (headers.some((header) => /^(?:x-google-)?dkim-signature$/i.test(header.name) && /\bd=(?:gmail|googlemail|[\w.-]*\.?1e100|google)\.(?:com|net)\b/i.test(header.value))) return [];
  return [{ code: 'gmail-forged', severity: 'warning', params: { host: origin.reverseName ?? origin.claimedName ?? origin.ip } }];
}

/**
 * Finds the server that handed the email to the recipient's mail provider.
 * Only servers of that provider are trusted, as senders can forge all older entries.
 * Hops run from oldest to newest.
 */
export function findSenderOrigin(hops: ReceivedHop[]): SenderOrigin | null {
  const newestBy = hops.at(-1)?.by;
  if (!newestBy) return null;
  const receiver = baseDomain(newestBy);

  let origin: SenderOrigin | null = null;
  for (let index = hops.length - 1; index >= 0; index--) {
    const hop = hops[index];
    if (!hop.by || baseDomain(hop.by) !== receiver) break;
    if (hop.ip && isPublicIp(hop.ip)) origin = { ip: hop.ip, claimedName: hop.from, reverseName: hop.reverseName ?? null, receivedAt: hop.date };
  }
  return origin;
}

// Rented virtual servers that hand an email straight to the recipient's provider, with no mail service in between.
// Only hosts measured on 2026-11-09: 17 of 255 private spam emails (all Google Cloud), 12 of 1303 Nazario 2023-2025 emails
// (Contabo and OVH), none of 1872 legitimate emails or 5149 Apache list emails. Hetzner (your-server.de) and Azure
// (cloudapp.azure.com) were left out, as they matched 3 legitimate emails.
const CLOUD_VM_PATTERN = /(?:^|\.)(?:bc\.googleusercontent\.com|contaboserver\.net|ip-\d{1,3}-\d{1,3}-\d{1,3}\.eu|pub\d+\.etik-cloud\.com|static\.cloudzy\.com)$/;
// Cloudzy was added on 2026-12-15: 4 private spam emails, none of 1872 legitimate ones. OVH's vps-*.vps.ovh.* names were
// left out, as they matched 1 legitimate email.
// Mail servers can lag a few minutes, and senders' clocks too. Measured on 2026-11-09 with more than two hours:
// 1 of 255 private spam emails, 21 of 1303 Nazario 2023-2025 emails, none of 1872 legitimate emails or 5149 Apache list emails.
const FUTURE_DATE_HOURS = 2;
// Endings under which a company rarely runs the server that delivers its email. Added on 2026-11-29.
const CHEAP_SERVER_PATTERN = /\.(?:sbs|pics|help|xyz|top|click|icu|buzz|monster|rest|cfd|lat|bond|cyou|quest|tk)$/;
// Spam templates paste in the header block of an old email to look as if it had travelled through big providers.
// A real route is finished within days, so half a year leaves room for any queue. Added on 2026-11-29.
const OLD_ENTRY_DAYS = 180;

/** A time from a Date or Received header, with a trailing comment such as "(CET)" left out. */
function parseMailDate(value: string): number {
  return Date.parse(value.replace(/\s*\([^)]*\)\s*$/, ''));
}

/** Signs in how the email reached the recipient's provider, read only from entries that provider wrote. */
export function findOriginIssues(origin: SenderOrigin | null, date: string | null): Finding[] {
  const findings: Finding[] = [];
  if (!origin) return findings;
  const server = [origin.reverseName, origin.claimedName?.toLowerCase().replace(/\.$/, '')].find((name) => name && CHEAP_SERVER_PATTERN.test(name));
  if (server) {
    findings.push({ code: 'server-cheap-ending', severity: 'note', params: { host: server } });
  }
  if (origin.reverseName && CLOUD_VM_PATTERN.test(origin.reverseName)) {
    findings.push({ code: 'sender-cloud-vm', severity: 'warning', params: { host: origin.reverseName } });
  }
  if (date && origin.receivedAt) {
    const hours = (parseMailDate(date) - parseMailDate(origin.receivedAt)) / 3_600_000;
    if (hours > FUTURE_DATE_HOURS) {
      findings.push({ code: 'date-in-future', severity: 'note', params: { hours: String(Math.round(hours)) } });
    }
  }
  return findings;
}

/**
 * A delivery entry far older than the newest one. Older entries can be forged, which is the point here:
 * the newest one comes from the recipient's provider and dates the arrival. Hops run from oldest to newest.
 */
export function findRouteIssues(hops: ReceivedHop[]): Finding[] {
  const newest = parseMailDate(hops.at(-1)?.date ?? '');
  const oldest = Math.min(...hops.map((hop) => parseMailDate(hop.date ?? '')).filter(Number.isFinite));
  const days = (newest - oldest) / 86_400_000;
  return days > OLD_ENTRY_DAYS ? [{ code: 'old-route-entry', severity: 'warning', params: { days: String(Math.round(days)) } }] : [];
}

const RECIPIENT_HEADERS = new Set(['to', 'cc', 'delivered-to', 'x-original-to', 'envelope-to', 'x-envelope-to', 'x-delivered-to']);
const ADDRESS_PATTERN = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Finds the addresses this email was delivered to, which identify the person reporting it. */
export function findRecipientAddresses(headers: Header[]): string[] {
  const addresses = new Set<string>();
  for (const { name, value } of headers) {
    const lower = name.toLowerCase();
    const relevant = RECIPIENT_HEADERS.has(lower) ? value : lower === 'received' ? (/\bfor\s+<?([^\s<>;]+@[^\s<>;]+)>?/i.exec(value)?.[1] ?? '') : '';
    for (const match of relevant.matchAll(ADDRESS_PATTERN)) addresses.add(match[0]);
  }
  return [...addresses];
}

/** Replaces the recipient addresses wherever they appear in a text. */
export function redactRecipients(text: string, addresses: string[]): string {
  let result = text;
  for (const address of addresses) {
    result = result.replace(new RegExp(address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[redacted]');
  }
  return result;
}

// Blind copies and forwarding can name the person reporting, or someone they forwarded to. These headers do not count
// as recipients for the checks, but leave the browser only blanked.
const PRIVATE_HEADERS = new Set([
  ...RECIPIENT_HEADERS,
  'bcc', 'resent-to', 'resent-cc', 'resent-bcc', 'resent-from', 'resent-sender',
  'x-forwarded-to', 'x-forwarded-for', 'x-original-recipient', 'original-recipient',
]);

/** Blanks recipient and forwarding headers entirely, as they also hold names, and redacts their addresses elsewhere. */
export function redactHeaderBlock(raw: string, addresses: string[]): string {
  const lines: string[] = [];
  const found = new Set(addresses);
  let insidePrivateHeader = false;
  for (const line of raw.split(/\r?\n/)) {
    const isContinuation = /^[ \t]/.test(line);
    if (!isContinuation) {
      const name = line.slice(0, Math.max(line.indexOf(':'), 0)).trim().toLowerCase();
      insidePrivateHeader = PRIVATE_HEADERS.has(name);
      lines.push(insidePrivateHeader ? `${line.slice(0, line.indexOf(':'))}: [redacted]` : line);
    } else if (!insidePrivateHeader) {
      lines.push(line);
    }
    if (insidePrivateHeader) for (const match of line.matchAll(ADDRESS_PATTERN)) found.add(match[0]);
  }
  return redactRecipients(lines.join('\n'), [...found]);
}
