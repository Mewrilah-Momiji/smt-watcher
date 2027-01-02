import type { Finding, FindingCode } from './findings';
import { identifyPattern, type FraudPattern } from './fraudPattern';
import type { ASSESSMENT_LEVELS } from './sharedLists';

export type AssessmentLevel = (typeof ASSESSMENT_LEVELS)[number];

export interface Assessment {
  level: AssessmentLevel;
  /** Findings that led to this level. */
  reasons: Finding[];
  /** Signs that typically belong to fraud rather than plain advertising. */
  phishingSigns: boolean;
  pattern?: FraudPattern;
}

/**
 * Weights reflect how well each signal separated spam from legitimate email in local measurements.
 * Signals at 0 are still shown but do not count: they either depend on the mail provider
 * (no-check-results, not-authenticated) or do not point to spam (return-path, message-id, a signed sender's Reply-To or tracking links).
 */
const WEIGHTS: Record<FindingCode, number> = {
  'dmarc-failed': 3,
  'spf-failed': 3,
  'display-name-spoof': 3,
  'brand-impersonation': 3,
  'link-ip-host': 3,
  'risky-attachment': 3,
  'dkim-failed': 2,
  'spf-softfail': 2,
  'link-punycode': 2,
  // Measured on 2027-01-01: one new spam email, none of 28418 in the collections, 20066 of them legitimate.
  'link-path-authority': 2,
  'link-shortener': 1,
  'credential-request': 1,
  'display-name-domain': 1,
  'hidden-characters': 3,
  'styled-letters': 3,
  'garbled-sender-name': 2,
  'unfilled-placeholder': 3,
  'windfall-promise': 3,
  'external-brand-action': 3,
  'vehicle-catalogue': 3,
  'dating-promotion': 3,
  // Raised from 2 on 2026-11-06: 14 of 239 private spam emails, none of 1872 legitimate ones, 10 more at many signs.
  'liquidation-offer': 3,
  'gift-shipping-fee': 3,
  'hidden-filler-text': 2,
  'to-stranger': 1,
  // Measured on 2026-11-09: 17 of 255 private spam emails, none of 1872 legitimate emails or 5149 Apache list emails.
  'sender-cloud-vm': 2,
  // Measured on 2026-11-09: 1 of 255 private spam emails and 21 in Nazario 2023-2025, none of 1872 legitimate or 5149 Apache list emails.
  'date-in-future': 1,
  // Measured on 2026-11-10: 7 of 257 private spam emails and 13 in the public collections, none of 1872 legitimate emails or 5149 Apache list emails.
  'reply-freemail-in-body': 2,
  // Measured on 2026-11-11: 46 of 262 private spam emails and 342 in the public collections, none of 1872 legitimate emails or 5149 Apache list emails.
  'local-part-as-name': 2,
  // The next three were measured on 2026-11-29. None of them matched any of 1872 legitimate emails or 5149 Apache list emails.
  // 45 private spam emails, none in Nazario 2024/2025, Phishing Pot or Untroubled.
  'old-route-entry': 2,
  // 6 private spam emails and 12 in Nazario 2024/2025.
  'server-cheap-ending': 2,
  // 2 private spam emails and 1 in Nazario 2024.
  'brand-domain-unverified': 2,
  // The next three were measured on 2026-12-15. None of them matched any of 1872 legitimate emails, 5149 Apache list
  // emails or 13046 Princeton emails. 48 private spam emails and 6 in Untroubled October 2026.
  'mass-mailer-script': 2,
  // 24 private spam emails.
  'relayed-other-sender': 2,
  // 3 private spam emails.
  'freemail-subdomain': 2,
  // The next two were measured on 2026-12-25: 11 and 17 of 741 private spam emails and 7 and 6 of 23 new ones, none of
  // 1872 legitimate emails.
  'borrowed-logo': 2,
  'gmail-resent': 2,
  'gmail-forged': 2,
  'app-sideload': 3,
  'bulk-read-receipt': 2,
  'crypto-recovery': 2,
  // Measured on 2026-11-08: 1 of 244 private spam emails and 3 in the public spam and phishing collections, none of 1872 legitimate emails or 5149 Apache list emails.
  'extortion-threat': 3,
  'advertorial': 1,
  'plain-password': 1,
  'reply-to-freemail': 2,
  'to-sender-only': 1,
  'random-sender-domain': 1,
  'link-public-host': 2,
  'foreign-script': 2,
  'fake-reply': 2,
  'address-in-subject': 2,
  'address-greeting': 2,
  'recipient-org-in-name': 2,
  'mixed-script-words': 3,
  'risky-tld': 1,
  'role-name-external': 2,
  'provider-spam-verdict': 2,
  'sender-domain-invalid': 2,
  'bulk-sender-address': 3,
  'reply-to-other-domain': 1,
  'link-text-mismatch': 1,
  'sender-missing': 1,
  'recipients-hidden': 2,
  'subject-missing': 1,
  'no-check-results': 0,
  'not-authenticated': 0,
  'return-path-other-domain': 0,
  'reply-to-signed-sender': 0,
  // Votes alone may not make an email risky, and they may never make one look safe.
  'db-reported-spam': 1,
  'db-reported-unverified': 0,
  'db-reported-legit': 0,
  'db-disputed': 0,
  'db-seen-spam': 0,
  'link-text-signed-sender': 0,
  'message-id-missing': 0,
};

const PHISHING_CODES = new Set<FindingCode>(['external-brand-action', 'vehicle-catalogue', 'brand-impersonation', 'display-name-spoof', 'credential-request', 'risky-attachment', 'link-ip-host', 'hidden-characters', 'mixed-script-words', 'styled-letters', 'windfall-promise', 'app-sideload', 'liquidation-offer', 'crypto-recovery', 'gift-shipping-fee', 'extortion-threat', 'brand-domain-unverified']);

const MANY_SIGNS_SCORE = 3;

/** Strongest signs first, as only the first few are shown right away. */
export function rankFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => WEIGHTS[b.code] - WEIGHTS[a.code]);
}

// Measured on 2026-11-19: 3 of the 4 legitimate emails with a fraud warning had only this reason, a DKIM pass and a link to
// the sender's own or same-named domain. No spam or phishing email in the private or public collections had all three.
function isSignedOwnAccountNotice(reasons: Finding[]): boolean {
  return reasons.length === 1 && reasons[0].code === 'credential-request' && reasons[0].params?.signedOwnLink === 'yes';
}

/**
 * An email whose links all lead to public hosting, one of them to an uploaded web page, counts as much as a failed SPF check.
 * So does a link to unsubscribe that leads to file storage, and a hidden block of random text.
 */
function weightOf(finding: Finding): number {
  if (finding.code === 'link-public-host' && (finding.params?.onlyHostedPage === 'yes' || finding.params?.storedUnsubscribe === 'yes')) return 3;
  if (finding.code === 'hidden-filler-text' && finding.params?.randomText === 'yes') return 3;
  return WEIGHTS[finding.code];
}

export function assess(findings: Finding[]): Assessment {
  const reasons = findings.filter((finding) => WEIGHTS[finding.code] > 0);
  const score = reasons.reduce((sum, finding) => sum + weightOf(finding), 0);
  const phishingSigns = !isSignedOwnAccountNotice(reasons) && reasons.some((finding) => PHISHING_CODES.has(finding.code));
  return {
    level: score >= MANY_SIGNS_SCORE ? 'many-signs' : score > 0 ? 'some-signs' : 'no-signs',
    reasons,
    phishingSigns,
    pattern: identifyPattern(reasons, phishingSigns),
  };
}
