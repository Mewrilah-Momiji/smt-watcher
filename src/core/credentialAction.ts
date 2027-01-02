import { htmlActions, httpUrl, normalizeActionText } from './htmlActions';
import { embeddedTargets } from './actionTargets';
import type { MailContent } from './content';
import { baseDomain } from './findings';

const PERSONALIZED_ACCOUNT_ACTION = /^(?:upgrade|validate|verify|confirm)\s+(?:your\s+)?(?:e-?mail(?:\s+address)?|account)$/i;
const REJECTED_PAYMENT = /\b(?:cobro|pago)\b.{0,45}\b(?:rechazad[oa]|denegad[oa]|fallid[oa])\b/i;
const PAYMENT_ACTION = /^(?:concluir|completar|finalizar|reintentar|actualizar|continuar|pagar)(?: (?:el )?pago| ahora| con el pago)?$/i;
export const DELIVERY_DOMAINS = new Set([
  'exct.net', 'exacttarget.com', 'sendgrid.net', 'cordial.io', 'mailchimp.com', 'list-manage.com',
  'campaign-archive.com', 'cmail19.com', 'responsys.net', 'constantcontact.com', 'rs6.net',
  'mailgun.org', 'mandrillapp.com', 'sailthru.com', 'cmail20.com', 'emltrk.com',
]);

const CALLBACK_BRAND = /\b(paypal|amazon|apple|microsoft|netflix|norton|mcafee|geek squad)\b/i;
const CHARGE = /(?:processing charge|charged|transaction|payment|invoice|purchase).{0,100}(?:[$€£]\s*\d|\b\d+(?:[.,]\d+)?\s*(?:USD|EUR|GBP)\b)/i;
const CALL = /\b(?:call|phone|contact)\b/i;
const DISPUTE = /\b(?:cancel|dispute|did not (?:apply|authorize|purchase|place)|unauthori[sz]ed|identity theft)\b/i;
const PHONE = /(?<!\w)(?:\+\d{1,3}[ .-]+)?\(?\d{2,4}\)?[ .-]+\d{2,4}[ .-]+\d{3,4}(?!\w)/g;

/** Checks the actual button for a personalized account link or an off-domain payment action. */
export function externalAccountActions(content: MailContent, fromDomain: string, recipients: string[]): Record<string, string> {
  const html = content.bodyHtml ?? '';
  const personalized = recipients.length > 0 && /email(?:=|&#0*61;|&#x0*3d;|%(?:25)?3d)/i.test(html);
  const rejectedPayment = /\b(?:rechazad|denegad|fallid)/i.test(html)
    && REJECTED_PAYMENT.test(normalizeActionText((content.subject ?? '') + ' ' + html.replace(/<[^<>]*>/g, ' ')));
  const params: Record<string, string> = {};
  if (!personalized && !rejectedPayment) return params;

  const addresses = new Set(recipients.map((address) => address.toLowerCase()));
  const mailDomains = new Set([baseDomain(fromDomain), ...recipients.map((address) => baseDomain(address.split('@').at(-1)!))]);
  for (const { label, href } of htmlActions(html)) {
    const accountButton = personalized && PERSONALIZED_ACCOUNT_ACTION.test(label);
    const paymentButton = rejectedPayment && PAYMENT_ACTION.test(label);
    if (!accountButton && !paymentButton) continue;
    const url = httpUrl(href);
    if (!url) continue;
    if (paymentButton) {
      const host = url.hostname.replace(/\.$/, '');
      const domain = baseDomain(host);
      if (!mailDomains.has(domain) && !DELIVERY_DOMAINS.has(domain)) params.rejectedPaymentHost ??= host;
    }
    if (!accountButton) continue;
    // The address and the foreign host must belong to the same URL.
    for (const target of [url, ...embeddedTargets(url)]) {
      const host = target.hostname.replace(/\.$/, '');
      if (mailDomains.has(baseDomain(host))) continue;
      for (const [key, value] of target.searchParams) {
        if (key.toLowerCase() === 'email' && addresses.has(value.trim().toLowerCase())) params.recipientActionHost ??= host;
      }
    }
  }
  return params;
}

/** Checks for a branded charge followed by a request to dispute it by phone. `sentByBrand` uses the brand list's own domains. */
export function unexpectedChargeCallback(content: MailContent, sentByBrand: (brand: string) => boolean): string | null {
  const brand = CALLBACK_BRAND.exec(content.subject ?? '')?.[1].toLowerCase();
  if (!brand || sentByBrand(brand)) return null;

  for (const body of [content.bodyText ?? '', (content.bodyHtml ?? '').replace(/<[^<>]*>/g, ' ')]) {
    const text = normalizeActionText(body);
    if (!CHARGE.test(text)) continue;
    for (const number of text.matchAll(PHONE)) {
      const context = text.slice(Math.max(0, number.index - 150), number.index + number[0].length + 105);
      if (CALL.test(context) && DISPUTE.test(context)) return brand;
    }
  }
  return null;
}
