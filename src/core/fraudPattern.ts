import type { Finding, FindingCode } from './findings';

export type PatternKind = 'vehicle' | 'liquidation' | 'dating' | 'delivery' | 'points' | 'account'
  | 'payment' | 'callback' | 'extortion' | 'recovery' | 'advance' | 'gift' | 'app';

export interface FraudPattern {
  kind: PatternKind;
  evidence: Finding[];
}

/** Explain an existing assessment without adding a finding, changing a score or inferring intent from delivery errors. */
export function identifyPattern(reasons: Finding[], phishingSigns: boolean): FraudPattern | undefined {
  const get = (code: FindingCode) => reasons.find(f => f.code === code);
  const matches: FraudPattern[] = [];
  const add = (kind: PatternKind, ...evidence: Finding[]) => matches.push({ kind, evidence });

  // Dating promotions are spam. This label alone must never imply credential theft.
  const dating = get('dating-promotion');
  if (dating) add('dating', dating);
  if (!phishingSigns) return matches[0];

  const action = get('external-brand-action');
  if (action?.params?.host && action.params.action) {
    switch (action.params.brand) {
      case 'DHL': add('delivery', action); break;
      case 'BahnBonus': add('points', action); break;
      case 'N26':
      case 'Easybank': add('account', action); break;
    }
  }
  const credential = get('credential-request');
  if (credential?.params?.callbackBrand) add('callback', credential);
  else if (credential?.params?.rejectedPaymentHost) add('payment', credential);
  else if (credential?.params?.recipientActionHost && !action) add('account', credential);

  for (const [code, kind] of [
    ['vehicle-catalogue', 'vehicle'], ['extortion-threat', 'extortion'], ['app-sideload', 'app'],
    ['gift-shipping-fee', 'gift'],
  ] as const) {
    const finding = get(code);
    if (finding) add(kind, finding);
  }

  // Large sums and lottery or inheritance news also occur in newsletters.
  const reply = get('reply-freemail-in-body') ?? get('reply-to-freemail');
  const windfall = get('windfall-promise');
  if (windfall && reply) add('advance', windfall, reply);

  // An insolvency sale or recovery service may be genuine. Require an independent
  // sign that replies or the advertised identity do not match the sender.
  const identity = reply ?? get('display-name-spoof') ?? get('brand-impersonation');
  const liquidation = get('liquidation-offer');
  const recovery = get('crypto-recovery');
  if (identity && liquidation) add('liquidation', liquidation, identity);
  if (identity && recovery) add('recovery', recovery, identity);

  // A routine account notice, even with authentication errors, is too ambiguous.
  if (!matches.length && credential && !credential.params?.signedOwnLink) {
    const supporting = get('brand-impersonation') ?? get('display-name-spoof') ?? get('link-ip-host')
      ?? reasons.find(f => f.code === 'link-public-host' && f.params?.onlyHostedPage === 'yes');
    if (supporting) add('account', credential, supporting);
  }
  // Preserve all individual findings when no single interpretation stands out.
  return matches.length === 1 ? matches[0] : undefined;
}
