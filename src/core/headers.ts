import { decodeWords } from 'postal-mime';
import { collectProviderSignals, providerSaysSpam, summarizeAuthentication, type AuthSummary, type ProviderSignal } from './auth';
import { extractLinks, findContentIssues, type MailContent } from './content';
import { baseDomain, findIssues, isSignedBySender, parseAddress, type Finding } from './findings';
import { findOriginIssues, findRecipientAddresses, findForgedGmail, findResentGmail, findRouteIssues, findSenderOrigin } from './senderOrigin';

export interface Header {
  name: string;
  value: string;
}

// The patterns below were measured on 2026-12-15. None of them matched any of 1872 legitimate emails.
// A home-made sending script: 46 private spam emails, most from one wave of product spam sent from Google Cloud.
const SCRIPT_MAILER_PATTERN = /BatchSender|^Python\//i;
// A random word and a long number, as in "tjeywdjteswuhgj 42.44850.65997": 2 private spam emails.
const RANDOM_MAILER_PATTERN = /^[a-z]{6,}\s+\d+(?:\.\d+)*\.\d{5,}$/;
// Microsoft and Google give no one an address under a subdomain of their free mail domains: 3 private spam emails.
const FREEMAIL_SUBDOMAIN_PATTERN = /^(?:[a-z0-9-]+\.)+((?:gmail|googlemail|hotmail|live|outlook|msn)\.(?:com|de|nl|fr|es|it|at|ch|be|co\.uk))$/;
// A template field left in a header, as in "Feedback-ID: campaign:{{apple.co.jp}}:mailer": 24 private spam emails.
const HEADER_PLACEHOLDER_PATTERN = /\{\{[^{}\r\n]{1,40}\}\}/;

/** Signs in header lines that only sending programs write. */
export function findMailerIssues(headers: Header[], senderDomain: string | null): Finding[] {
  const findings: Finding[] = [];
  const mailer = headers.find((h) => h.name.toLowerCase() === 'x-mailer')?.value.trim();
  if (mailer && (SCRIPT_MAILER_PATTERN.test(mailer) || RANDOM_MAILER_PATTERN.test(mailer))) {
    findings.push({ code: 'mass-mailer-script', severity: 'note', params: { mailer: mailer.slice(0, 60) } });
  }
  // Gmail notes the address an email was first written from when someone sends it on under another one.
  const original = parseAddress(headers.find((h) => h.name.toLowerCase() === 'x-google-original-from')?.value ?? null);
  if (original?.domain && senderDomain && baseDomain(original.domain) !== baseDomain(senderDomain)) {
    findings.push({ code: 'relayed-other-sender', severity: 'warning', params: { address: original.address! } });
  }
  const provider = senderDomain ? FREEMAIL_SUBDOMAIN_PATTERN.exec(senderDomain.toLowerCase())?.[1] : undefined;
  if (provider && senderDomain) {
    findings.push({ code: 'freemail-subdomain', severity: 'warning', params: { domain: senderDomain, provider } });
  }
  return findings;
}

/** Whether a header line carries a template field that was never filled in. */
export function hasHeaderPlaceholder(headers: Header[]): boolean {
  return headers.some((h) => HEADER_PLACEHOLDER_PATTERN.test(h.value));
}

export interface ReceivedHop {
  from: string | null;
  by: string | null;
  ip: string | null;
  /** The name the receiving server found for the IP address, written in parentheses before it. */
  reverseName?: string | null;
  date: string | null;
}

export interface HeaderReport {
  qrAvailable?: boolean;
  qr?: import('./qr').QrResult;
  from: string | null;
  to: string | null;
  subject: string | null;
  date: string | null;
  returnPath: string | null;
  replyTo: string | null;
  messageId: string | null;
  /** From oldest to newest. Early entries can be forged. */
  received: ReceivedHop[];
  authentication: AuthSummary;
  providerSignals: ProviderSignal[];
  findings: Finding[];
  rawHeaders: string;
  /** Addresses in rawHeaders that identify the recipient. */
  recipientAddresses: string[];
  bodyText: string | null;
  /** Base domains of the email's links, sorted. */
  linkDomains: string[];
  /** Without HTML, links can only be read from the plain text. */
  hasHtml: boolean;
}

/** Splits a header block and joins folded lines. */
export function parseHeaders(raw: string): Header[] {
  const headers: Header[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line === '') break;
    if (/^[ \t]/.test(line)) {
      const last = headers.at(-1);
      if (last) last.value += ' ' + line.trim();
      continue;
    }
    const colon = line.indexOf(':');
    if (colon > 0) {
      headers.push({ name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() });
    }
  }
  return headers;
}

/**
 * A mass mailing that asks for a read receipt, which shows a spammer that somebody uses the address. People ask for
 * receipts in single emails, so only emails that call themselves bulk count. Measured on
 * 2026-12-26: 2 of 741 private spam emails, none of 1872 legitimate ones, 553 of them bulk.
 */
function asksBulkReceipt(headers: Header[]): boolean {
  const has = (name: RegExp, value = /\S/) => headers.some((header) => name.test(header.name) && value.test(header.value));
  return has(/^(?:disposition-notification-to|return-receipt-to|x-confirm-reading-to)$/i)
    && (has(/^list-unsubscribe$/i) || has(/^precedence$/i, /^\s*(?:bulk|junk)\b/i));
}

export function parseReceived(value: string): ReceivedHop {
  const semicolon = value.lastIndexOf(';');
  const route = semicolon >= 0 ? value.slice(0, semicolon) : value;
  // The IP must come from the "from" part, as the "by" part names the receiving server.
  const fromPart = route.split(/\bby\s/i)[0];
  return {
    from: /\bfrom\s+(\S+)/i.exec(route)?.[1] ?? null,
    by: /\bby\s+(\S+)/i.exec(route)?.[1] ?? null,
    ip:
      /\[(?:IPv6:)?([0-9a-f:.]+)\]/i.exec(fromPart)?.[1] ??
      /\(((?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]*:[0-9a-f:.]+)\)/i.exec(fromPart)?.[1] ??
      null,
    reverseName: /\(([^\s()[\]]+\.[^\s()[\]]+)\s+\[/.exec(fromPart)?.[1]?.toLowerCase().replace(/\.$/, '') ?? null,
    date: semicolon >= 0 ? value.slice(semicolon + 1).trim() || null : null,
  };
}

/** Addresses the receiving servers name as the recipient, which the sender cannot choose. */
function findEnvelopeRecipients(headers: Header[]): string[] {
  const top = new Set<string>();
  const delivered = new Set<string>();
  const received = new Set<string>();
  let seenReceived = false;
  for (const { name, value } of headers) {
    const lower = name.toLowerCase();
    const isDelivery = ['delivered-to', 'x-original-to', 'envelope-to'].includes(lower);
    const relevant = isDelivery ? value
      : lower === 'received' ? (/\bfor\s+<?([^\s<>;]+@[^\s<>;]+)>?/i.exec(value)?.[1] ?? '') : '';
    for (const match of relevant.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) {
      const address = match[0].toLowerCase();
      if (isDelivery && !seenReceived) top.add(address);
      (isDelivery ? delivered : received).add(address);
    }
    if (lower === 'received') seenReceived = true;
  }
  // The own provider's delivery headers above the first Received line name the real recipient. Lower ones and the
  // Received lines of earlier servers can name someone else, as in an email first delivered to a stranger and then
  // passed on in full. Added on 2026-11-20.
  return [...(top.size > 0 ? top : delivered.size > 0 ? delivered : received)];
}

export function buildReport(raw: string, content: Partial<MailContent> = {}): HeaderReport {
  const subject = content.subject ?? null;
  const bodyText = content.bodyText ?? null;
  const headers = parseHeaders(raw);
  const first = (name: string) =>
    headers.find((h) => h.name.toLowerCase() === name)?.value ?? null;

  const decoded = (name: string) => {
    const value = first(name);
    return value === null ? null : decodeWords(value);
  };

  const from = first('from');
  const replyTo = first('reply-to');
  const returnPath = first('return-path');
  const messageId = first('message-id');
  const authentication = summarizeAuthentication(headers);
  const sender = parseAddress(from);
  const received = headers
    .filter((h) => h.name.toLowerCase() === 'received')
    .map((h) => parseReceived(h.value))
    .reverse();

  return {
    from: from === null ? null : decodeWords(from),
    to: decoded('to'),
    subject: subject ?? decoded('subject'),
    date: first('date'),
    returnPath,
    replyTo: replyTo === null ? null : decodeWords(replyTo),
    messageId,
    rawHeaders: raw.trim(),
    recipientAddresses: findRecipientAddresses(headers),
    bodyText,
    linkDomains: [...new Set(extractLinks(content.bodyHtml ?? null, bodyText).map((link) => baseDomain(link.host)))].sort(),
    hasHtml: Boolean(content.bodyHtml),
    authentication,
    providerSignals: collectProviderSignals(headers),
    findings: [
      ...findIssues({
        from, replyTo, returnPath, messageId, authentication, listPost: /<mailto:([^>?]+)/i.exec(first('list-post') ?? '')?.[1] ?? null,
        // Only a header block with a delivery route is complete enough to say that To or the subject is missing.
        ...(first('received') !== null ? { to: decoded('to'), subject: subject ?? decoded('subject') } : {}),
        envelopeRecipients: findEnvelopeRecipients(headers),
        visibleRecipients: [decoded('to'), decoded('cc')].filter(Boolean).join(', ') || null,
        isList: headers.some((h) => /^list-(id|post)$/i.test(h.name)),
      }),
      // Providers also mark legitimate newsletters, so the verdict counts only for emails no sender signed.
      // Measured on 2026-11-05: 4 of the owner's 1872 legitimate emails, 52 of 237 spam emails.
      ...(providerSaysSpam(headers) && !(authentication.dkim?.result === 'pass' && !authentication.dkim.forgeable) ? [{ code: 'provider-spam-verdict' as const, severity: 'note' as const }] : []),
      ...findOriginIssues(findSenderOrigin(received), first('date')),
      ...findRouteIssues(received),
      ...findResentGmail(received, sender?.address ?? null, returnPath, headers.some((h) => /^list-(id|post)$/i.test(h.name))),
      ...findForgedGmail(headers, received, sender?.address ?? null, authentication.dkim),
      ...(asksBulkReceipt(headers) ? [{ code: 'bulk-read-receipt' as const, severity: 'note' as const }] : []),
      ...findMailerIssues(headers, sender?.domain ?? null),
      ...findContentIssues(
        { subject: subject ?? decoded('subject'), bodyText, bodyHtml: content.bodyHtml ?? null, attachmentNames: content.attachmentNames ?? [] },
        {
          fromName: sender?.name ?? '',
          fromDomain: sender?.domain ?? null,
          fromAddress: sender?.address ?? null,
          hasReplyHeaders: Boolean(first('in-reply-to') ?? first('references')),
          recipientAddresses: findRecipientAddresses(headers),
          signedBySender: isSignedBySender(sender?.domain, authentication.dkim),
          authentication,
          isList: headers.some((h) => /^list-(id|post)$/i.test(h.name)),
          headerPlaceholder: hasHeaderPlaceholder(headers),
        },
      ),
    ].sort((a, b) => Number(a.severity !== 'warning') - Number(b.severity !== 'warning')),
    received,
  };
}
