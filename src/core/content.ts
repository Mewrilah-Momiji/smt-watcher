import { BRANDS, SENDING_PLATFORMS, type Brand } from '../data/brands';
import { embeddedTargets, imitatesDomain } from './actionTargets';
import type { AuthSummary } from './auth';
import { DELIVERY_DOMAINS, externalAccountActions, unexpectedChargeCallback } from './credentialAction';
import { attributeOf, htmlActions, httpUrl, normalizeActionText } from './htmlActions';
import { baseDomain, type Finding } from './findings';
import { FREEMAIL_DOMAINS } from './sharedLists';

export interface MailContent {
  subject: string | null;
  bodyText: string | null;
  bodyHtml: string | null;
  attachmentNames: string[];
}

export interface MailContext {
  fromName: string;
  fromDomain: string | null;
  fromAddress: string | null;
  /** The email carries In-Reply-To or References, as real replies do. */
  hasReplyHeaders: boolean;
  recipientAddresses: string[];
  /** The domain in From passed DKIM. */
  signedBySender?: boolean;
  /** The provider's check results, if the headers hold any. */
  authentication?: AuthSummary;
  /** The email came through a mailing list, where people share their own addresses. */
  isList?: boolean;
  /** A header line carries a template field that was never filled in. */
  headerPlaceholder?: boolean;
}

export interface MailLink {
  host: string;
  /** The linked text, if the link comes from HTML. */
  visibleText: string | null;
  /** Set when the address ends in a web page file such as .html, as a page uploaded to a storage bucket does. */
  page?: true;
  /** Free public hosting that the address passes the reader on to, named in one of its parameters. */
  redirectHost?: string;
  /** Set when a link to unsubscribe leads to plain file storage. */
  storedUnsubscribe?: true;
  /** Set for Google's own redirect, which names its target only in code. */
  googleRedirect?: true;
  /** A public authority's domain that stands in the path, while the host belongs to someone else. */
  pathAuthority?: string;
}

const SHORTENERS = ['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 't.ly', 'rb.gy', 's.id', 'tiny.cc', 'bit.do', 'v.gd', 'abre.ai', 'share.google', 'lnk.ua'];
// abre.ai and share.google were added on 2026-12-15: 13 private spam emails, none of 1872 legitimate ones.
// lnk.ua was added on 2026-12-30 for a spam email from a forged Gmail address.

/** Google's redirect with a coded target hides where a link leads, like a short link. Added on 2026-12-26: none of 4404 legitimate public emails. */
const GOOGLE_REDIRECT = /^(?:https?:)?\/\/(?:www\.)?google\.[a-z.]{2,6}\/goto\?(?:[^#]*&)?url=(?!https?(?::|%3a))/i;

/** Free hosting that lets anyone publish a page under a well-known domain. */
// The hosts after r2.dev carried 60 of 481 phishing emails in the public Nazario corpus of 2025 and none of the owner's emails, measured on 2026-11-04.
const PUBLIC_FILE_HOSTS = ['storage.googleapis.com', 'firebasestorage.googleapis.com', 'docs.google.com', 'drive.google.com', 'sites.google.com', 'forms.gle', 'web.app', 'pages.dev', 'r2.dev', 'ipfs.io', 'dweb.link', 'vercel.app', 'netlify.app', 'glitch.me', 'replit.app', 'bubbleapps.io', 'contabostorage.com', 'workers.dev', 'firebaseapp.com', 'run.app', 'digitaloceanspaces.com', 'blob.core.windows.net', 'web.core.windows.net', 'script.google.com', 'justpaste.it'];
// Google Apps Script and justpaste.it were added on 2026-12-15: 7 private spam emails, none of 1872 legitimate ones.
// Spaces and Azure storage were added to the hosts above on 2026-11-29: 14 private spam emails, 3 in Nazario, 1 of 1872 legitimate emails.
const BUCKET_HOST_PATTERN = /\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/;
/** Hosts above that only hand out files and run no code. */
const FILE_STORAGE_HOSTS = ['storage.googleapis.com', 'firebasestorage.googleapis.com', 'r2.dev', 'contabostorage.com', 'digitaloceanspaces.com', 'blob.core.windows.net', 'web.core.windows.net'];
/** The word in the address or in the linked text, in the most common languages of the page. */
const UNSUBSCRIBE_WORD = /unsub|opt[-_ ]?out|abmeld|abbestell|austragen|désabonn|désinscri|desuscri|darse de baja|cancelar (?:la |su |tu |sua )?(?:suscripci|subscri|inscri)|disiscri|annulla(?:re)? (?:l['’])?iscri|uitschrijv|afmeld|avregistrer|avprenumer|wypisz|odhl[aá]s/i;
/** Gateways to IPFS, where a page cannot be taken down, often carry the name in their own domain. */
const IPFS_HOST_PATTERN = /(?:^|[.-])ipfs(?:[.-]|$)/;
const PRIVATE_IP = /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|0\.)|^\[(?:::1|f[cd][0-9a-f]*:|fe80:)/i;
/** Greetings in the languages the page reports in most, followed by an address instead of a name. */
const GREETING_PATTERN = '(?:dear|hello|hi|hallo|guten tag|sehr geehrte[rs]?|liebe[rs]?|bonjour|cher|ch[eè]re|ciao|gentile|hola|estimad[oa])';
/** A recipient's domain name shorter than this, such as gmx or web, is too common a word to look for in a sender's name. */
const ORG_NAME_MINIMUM = 4;
/** Mathematical alphanumerics such as 𝕁𝕒𝕦𝕔𝕙 look like letters, but filters do not read them as words. */
const STYLED_LETTERS = /[\u{1D400}-\u{1D7FF}]/gu;
const STYLED_LETTERS_MINIMUM = 5;
/**
 * Phonetic small capitals such as ᴜʙᴇʀ do the same. Only three or more in a row count: phonetic spelling mixes single ones
 * into other letters. Added on 2026-12-25 after a fake Uber email: none of 4404 legitimate public emails.
 */
const SMALL_CAPITALS = /[\u1d00-\u1d22\u0299\u0262\u029c\u026a\u029f\u0274\u0280\u028f\ua730\ua731]{3,}/g;
/** UTF-8 read as Latin-1: the ä in "Bestätigung" becomes Ã¤. */
const GARBLED_TEXT = /Ã[\u0080-¿]/;
const UNFILLED_PLACEHOLDER = /\[\s*(?:first_?name|last_?name|full_?name|name|vorname|nachname|e-?mail)\s*\]|\{\{\s*\w*name\w*\s*\}\}|%(?:first_?name|name|vorname)%/i;

/** Invisible characters. Scams put them inside words to get past filters. */
const HIDDEN = '\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\uFEFF';
const HIDDEN_ALL = new RegExp(`[\\u00AD${HIDDEN}]`, 'g');
const HIDDEN_IN_LINE = new RegExp(`\\p{L}[\\u00AD${HIDDEN}]+\\p{L}`, 'u');
const HIDDEN_IN_BODY = new RegExp(`\\p{L}[${HIDDEN}]+\\p{L}`, 'gu');
/** Unlike a sender's name, a subject can hold soft hyphens for a good reason, such as a quoted job title. */
const HIDDEN_IN_SUBJECT = new RegExp(`\\p{L}[${HIDDEN}]+\\p{L}`, 'u');
/**
 * A hidden snippet between two letters, as in Ba<span style="display:none">x7</span>nk, so that a filter reads other
 * words than you do. Added on 2026-11-29: 1 private spam email and 3 public ones, none of 1872 legitimate emails.
 */
const HIDDEN_SPLIT = /(?:\p{L}|&#\d+;)<(span|font|div|b|i)\b[^>]*style\s*=\s*["'][^"']*(?:display\s*:\s*none|font-size\s*:\s*0(?![.\d]))[^"']*["'][^>]*>[^<]{1,20}<\/\1>(?=\p{L}|&#)/giu;
/** Newsletter layouts hide a snippet here and there. */
const HIDDEN_SPLIT_MINIMUM = 5;
const TEXT_DIRECTION_OVERRIDE = /[‭‮]/;
const HIDDEN_BODY_MINIMUM = 3;
/** Spam scatters these through most words, while legitimate emails contain them only here and there. */
const HIDDEN_BODY_DENSITY = 0.01;

const FOREIGN_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Thai}]/gu;
const FOREIGN_SCRIPT_SHARE = 0.3;
const CYRILLIC = /\p{Script=Cyrillic}/gu;
/**
 * A word that mixes Latin with Cyrillic or Greek letters, such as "pаrt" with a Cyrillic а. Such look-alikes hide words from
 * filters. Measured on 2026-11-04: 10 of 999 phishing emails in Phishing Pot, 3 of 481 in Nazario, none of the owner's 1872
 * legitimate emails.
 */
const MIXED_SCRIPT_WORD = /(?=\p{L}*\p{Script=Latin})(?=\p{L}*[\p{Script=Cyrillic}\p{Script=Greek}])\p{L}{3,}/gu;
/** In the body a single mixed word can be a typo, so it takes this many. */
const MIXED_SCRIPT_BODY_MINIMUM = 2;
/**
 * Cheap top-level domains common in spam. Measured on 2026-11-05: 83 of 999 Phishing Pot emails, 26 of 481 Nazario emails,
 * 81 of 974 Untroubled spam emails, none of the owner's 1872 legitimate emails. Small genuine shops use some of them, so it is a weak sign.
 */
const RISKY_TLDS = new Set(['xyz', 'top', 'sbs', 'click', 'shop', 'online', 'site', 'icu', 'vip', 'live', 'buzz', 'monster', 'rest', 'cfd', 'lat', 'bond', 'space', 'store', 'tk', 'cyou', 'beauty', 'hair', 'quest', 'mom', 'autos', 'skin', 'today']);
/**
 * A department or role instead of a person or company. Measured on 2026-11-05 from a domain other than the recipient's:
 * 91 of 481 Nazario emails, 12 of 999 Phishing Pot emails, none of the owner's 1872 legitimate emails.
 */
const ROLE_NAME_PATTERN = /\b(?:admin|administrator|support team|help ?desk|it (?:department|support|team|service)|hr (?:department|team)|human resources|system|webmail|mail ?(?:server|admin|support)|postmaster|security team|account team|e-?mail (?:admin|support|team))\b/i;
const NAME_DOMAIN = /(?:^|[\s|(<])((?:[a-z0-9-]+\.)+(?:com|de|net|org|info|eu|at|ch|shop|biz))(?=$|[\s|)>,])/i;

const FAKE_REPLY_PATTERN = /^\s*(re|aw|wg|fw|fwd)\s*:/i;
const BULK_ADDRESS_PATTERN = /^(.*\d{8,}|null)@/i;
// Six or more letters without a vowel, such as qthshtjc.com: names registered in bulk. y counts as a vowel, as in rhythm.
const RANDOM_LABEL_PATTERN = /^[b-df-hj-np-tv-xz]{6,}$/i;
// "ATM-Karte" added on 2026-11-06: 1 of 239 private spam emails, none of 1872 legitimate ones.
// Compensation payouts added on 2026-11-10: 2 of 257 private spam emails and 1 in Untroubled 2026-10, none of 1872 legitimate emails or 5149 Apache list emails.
const WINDFALL_PATTERN = /(beg[üu]nstigter|erbschaft|lotterie|lottery|spende in h[öo]he|inheritance|atm[- ]?(?:karte|card)|entsch[äa]digungs(?:summe|zahlung|betrag|fonds)|compensation (?:fund|payment|sum|amount))/i;
// Also "500.000 US-Dollar" and "$". Measured on 2026-11-03: one more spam email and no legitimate one.
// The currency before the number, as in "€3,540,225.33", added on 2026-11-14: 1 of 316 private spam emails and 3 public ones,
// none of 1872 legitimate emails or 5149 Apache list emails.
const LARGE_AMOUNT_PATTERN = /\d{1,3}(?:[.,]\d{3}){1,3}(?:,\d{2})?\s*(?:€|eur(?:o)?\b|usd|(?:us[- ]?)?dollar|\$)|million|(?:€|\$|£|\beur|\busd|\bgbp)\s?\d{1,3}(?:[.,]\d{3}){1,3}(?:[.,]\d{2})?/i;
/** Licensed lotteries in Germany print this. Measured on one recipient's emails, no spam does. */
const GAMBLING_NOTICE = /gl[üu]cksspiel kann s[üu]chtig/i;
/** Shipping notices through a shop or service name the carrier like this. */
const SENT_THROUGH_PATTERN = /\s(?:via|über)\s/i;
// "Someone has ordered you a gift, pay only the shipping": a fee for a parcel that does not exist.
// Measured on 2026-11-07: 3 of 242 private spam emails, none of 1872 legitimate ones. The English wording found
// nothing in 4752 public spam emails or 5149 emails from Apache lists.
const GIFT_PATTERN = /(hat ihnen|f[üu]r sie)[^.]{0,80}(als geschenk|geschenkt)|als geschenk (bestellt|gekauft)|(?:has|have) (?:sent|ordered|bought) you an? (?:gift|present)|(?:ordered|bought|sent) (?:\w+ )?(?:for|to) you as an? (?:gift|present)/i;
const SHIPPING_FEE_PATTERN = /versandkosten|versandgeb[üu]hr|(?:shipping|delivery|postage) (?:fees?|costs?|charges?)/i;
// Text pushed far below the message, where no reader scrolls, to feed spam filters harmless words.
// Measured on 2026-11-07: 2 of 242 private spam emails, none of 1872 legitimate ones.
const FILLER_SPACER_PATTERN = /(?:padding|margin)-top\s*:\s*\d{4,}px/i;
// Long runs of random letters and digits in a block that is not shown do the same. Only the text counts, as five legitimate
// emails hold such runs in their attributes. The runs must be random, as newsletters hide whole versions of their text for phones.
// Measured on 2026-12-26: 1282 of 2999 Phishing Pot emails and 5 of 741 private spam emails, none of 1872 legitimate, 5149 Apache
// list or 13045 Princeton emails.
const HIDING_STYLE = /(?:display\s*:\s*none|visibility\s*:\s*hidden|(?:font-size|max-height|opacity)\s*:\s*0(?:\.0+)?(?![.\d]))/i;
const STYLE_ATTRIBUTE = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
/** Encoded data uses these characters too, so a run with +, /, =, _ or - in it does not count. */
const UNBROKEN_RUN = /[A-Za-z0-9+/=_-]+/g;
const RANDOM_RUN_LENGTH = 200;
const HIDDEN_RANDOM_MINIMUM = 1000;
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/** How many characters of a text belong to long random runs of letters and digits. */
function randomLength(text: string): number {
  let length = 0;
  for (const [run] of text.matchAll(UNBROKEN_RUN)) {
    if (run.length >= RANDOM_RUN_LENGTH && !/[^A-Za-z0-9]/.test(run) && /[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run)) length += run.length;
  }
  return length;
}

/** Reads the HTML once from start to end, as a pattern over whole blocks would take minutes on a crafted email. */
function hidesRandomText(html: string): boolean {
  let hiddenTag: string | null = null;
  let depth = 0;
  let random = 0;
  let position = 0;
  while (position < html.length) {
    const open = html.indexOf('<', position);
    const textEnd = open < 0 ? html.length : open;
    if (hiddenTag) {
      random += randomLength(html.slice(position, textEnd));
      if (random >= HIDDEN_RANDOM_MINIMUM) return true;
    }
    if (open < 0) break;
    const comment = html.startsWith('<!--', open);
    const close = html.indexOf(comment ? '-->' : '>', open);
    if (close < 0) break;
    position = close + (comment ? 3 : 1);
    const tag = comment ? null : /^<(\/?)([a-z][a-z0-9:]*)/i.exec(html.slice(open, Math.min(position, open + 40)));
    if (!tag) continue;
    const name = tag[2].toLowerCase();
    if (hiddenTag) {
      if (name === hiddenTag) depth += tag[1] ? -1 : 1;
      if (depth === 0) hiddenTag = null;
    } else if (!tag[1] && !VOID_TAGS.has(name)) {
      const style = STYLE_ATTRIBUTE.exec(html.slice(open, position));
      if (style && HIDING_STYLE.test(style[1] ?? style[2])) {
        hiddenTag = name;
        depth = 1;
      }
    }
  }
  return false;
}
// Fake lawyers and dealers sell goods from an insolvency or a closed business, against payment in advance.
// The wording after verwertungsverfahren was added on 2026-12-15: 10 private spam emails, none of 1872 legitimate ones.
const LIQUIDATION_PATTERN = /insolvenz(?:verfahren|verwertung|verkauf|ware)|verwertungsverfahren|\bstarug\b|betriebsaufl[öo]sung|bestand eines betriebs|aus einem laufenden verfahren|zur ver[äa]u[ßs]erung freigegeben|finanzierungsr[üu]ckl[äa]ufer|l[öo]sen unser (?:depot|lager)/i;
// Measured on 2026-11-06 on the private test set: 1 of 239 spam emails, none of 1872 legitimate ones.
const CRYPTO_RECOVERY_PATTERN = /(r[üu]ckgewinnung|wiederherstellung|recover(?:y|ing)?)\b[^.]{0,80}(krypto|crypto|forex|investition|investment)|(krypto|crypto|forex)[^.]{0,80}(r[üu]ckgewinnung|recover)/i;
// An app from outside the store, with the request to allow it: how banking malware for Android spreads. Warnings against it use
// the same words, so a word such as "never" shortly before rules it out. Added on 2026-12-26: none of 4404 legitimate public emails.
const SIDELOAD_PATTERN = /(?:不明なアプリ|提供元不明)[^。\n]{0,30}(?:許可|有効|オン)(?!しない|せず)|(?:erlauben?|zulassen|aktivieren?|installieren) sie[^.!?\n]{0,60}(?:unbekannte[nr]? (?:quellen?|apps?|herkunft))|unbekannte[nr]? (?:quellen?|apps?|herkunft)[“"”']?[^.!?\n]{0,40}(?:zulassen|erlauben|aktivieren)|(?:allow|enable|turn on|activate)[^.!?\n]{0,60}(?:unknown (?:sources?|apps?))/i;
const SIDELOAD_WARNING = /\b(?:never|not|don['’]t|avoid|nie|niemals|nicht|keine?n?|ohne)\b|しないで|ご注意|危険/i;
// Sextortion: a Bitcoin wallet together with at least two kinds of threat. Measured on 2026-11-08: 1 of 244 private spam emails,
// 1 in Nazario 2025, 2 in Untroubled 2026-09, none of 1872 legitimate emails or 5149 Apache list emails.
const EXTORTION_PAYMENT_PATTERN = /\b(bitcoin|btc)\b/i;
const EXTORTION_WALLET_PATTERN = /(wallet|adresse|address|brieftasche)/i;
const EXTORTION_THREAT_PATTERNS = [
  /\b(webcam|kamera|camera)\b/i,
  /\b(trojan|trojaner|spyware|malware|virus|rat)\b/i,
  /\b(24|48|72) ?(hours|stunden|h)\b/i,
  /\b(recorded|aufgenommen|aufgezeichnet|videos? (of|von) (you|dir|ihnen))\b/i,
  /\b(your|deine|ihre) (family|contacts|coworkers|colleagues|familie|kontakte|kollegen)\b/i,
  /\b(publish|veröffentlich|send (it|them) to)/i,
  /\b(police|polizei)\b/i,
  /\b(hacker|gehackt|hacked|access to (your|all) (device|devices|computer))\b/i,
];
const EXTORTION_MIN_THREATS = 2;

// Ads dressed up as an editorial report. Measured on 2026-11-06: 2 of 239 spam emails, none of 1872 legitimate ones.
// Publishers use these words too, so it counts little.
const ADVERTORIAL_PATTERN = /\b(sonderbericht|spezialreport|special report|advertorial)\b/i;
// A password sent in plain text. Measured on 2026-11-06: 1 of 239 spam emails and 1 of 1872 legitimate ones,
// so it is a hint about the risk rather than about spam.
const PLAIN_PASSWORD_PATTERN = /(ihr|dein|your)\s+(passwort|password|kennwort)\s*:\s*\S{6,}/i;

// The text asks you to answer at a free mail address that is not the sender's, which keeps the conversation away
// from the hijacked or signed account it came from. Measured on 2026-11-10: 7 of 257 private spam emails, 13 in the
// public spam collections, none of 1872 legitimate emails. Mailing lists are left out, as 4 Apache list emails matched.
const EMAIL_ADDRESS_PATTERN = /[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g;
const REPLY_REQUEST_PATTERN = /antwort|antworten|kontakt|senden|schreiben|übermitteln|reply|respond|contact|write to|send (?:it|them|your)/i;

/** A free mail address in the text, other than the sender's domain, with a request to write there shortly before it. */
function freemailReplyInBody(text: string, fromDomain: string | null): string | null {
  const fromBase = fromDomain ? baseDomain(fromDomain) : null;
  for (const match of text.matchAll(EMAIL_ADDRESS_PATTERN)) {
    const domain = baseDomain(match[1].toLowerCase());
    if (!FREEMAIL_DOMAINS.has(domain) || domain === fromBase) continue;
    if (REPLY_REQUEST_PATTERN.test(text.slice(Math.max(0, match.index - 200), match.index + 50))) return match[0];
  }
  return null;
}

const HTML_EXTENSIONS = new Set(['html', 'htm', 'shtml']);
const RISKY_EXTENSIONS = new Set(['exe', 'scr', 'com', 'bat', 'cmd', 'pif', 'js', 'jse', 'vbs', 'vbe', 'wsf', 'hta', 'lnk', 'msi', 'iso', 'img', 'ps1', 'jar', ...HTML_EXTENSIONS, 'docm', 'xlsm']);

// "Bestätigen Sie Ihre Daten" and "Daten jetzt bestätigen" were added on 2026-11-08: 1 of 244 private spam emails, none of 1872 legitimate ones.
// Fake storage alerts that lure to a login page. Measured on 2026-11-09 in emails with a link: 6 of 254 private spam emails
// (3 of them Japanese), 4 in Nazario 2023-2025, 19 in Untroubled 2026-09/10, none of 1872 legitimate emails or 5149 Apache list emails.
// "Your storage is full", "run out of space" and "syncing disabled" added on 2026-11-14: 1 of 316 private spam emails and 17 public
// ones, none of 1872 legitimate emails or 5149 Apache list emails.
const STORAGE_ALERT_PATTERN = /your (cloud |icloud |drive |email |mailbox )?storage is (almost |nearly )?full|(you have|you've|has) run out of (storage|space)|sync(ing|hronization)? (has been |is )?(disabled|paused|stopped)|(dein|ihr) speicher(platz)? ist (fast )?voll|storage (limit|space|quota|capacity)[^.!\n]{0,40}(reached|full|exceeded|used up)|storage plan[^.!\n]{0,60}(expired|expiring|failed|renew|upgrade|suspended)|(renew|upgrade|update) your storage plan|(cloud|storage|drive|backup) (services? |account )?(has been |have been |is |are )?(disabled|suspended|paused|deactivated|blocked)|speicher(platz|limit|kapazität|plan)[^.!\n]{0,40}(voll|erreicht|überschritten|aufgebraucht|abgelaufen|läuft ab)|(cloud|speicher|backup)[- ]?(dienste?|konto)?[^.!\n]{0,20}(deaktiviert|gesperrt|pausiert|ausgesetzt)|ストレージ[^。\n]{0,30}(更新|容量|上限|失敗|停止|消失)/i;
/**
 * A request, not a mention: legitimate emails often just name login details, for example to warn about phishing.
 * Declined payments and "update billing" added on 2026-11-19 after a fake antivirus renewal: in emails with a link 2 of 334 private
 * spam emails and 31 public ones, none of 1872 legitimate emails or 5149 Apache list emails. 3 Untroubled emails rose to many signs.
 */
const CREDENTIAL_PATTERN = /passwort (best[aä]tigen|eingeben|erneuern)|konto (verifizieren|best[aä]tigen|gesperrt|wird gesperrt)|(zugangs|anmelde)daten (best[aä]tigen|eingeben|aktualisieren|[üu]berpr[üu]fen|verifizieren)|(best[aä]tigen|aktualisieren|[üu]berpr[üu]fen|verifizieren) sie ihre (zugangs|anmelde)daten|verify your (account|identity|login details)|confirm your (account|password|login details)|account (suspended|locked|will be)|update your (information|payment|billing|details)|update billing\b|payment (was|has been|got) declined|(subscription|renewal) payment (has )?failed|(zahlung|abbuchung) (wurde |ist )?(abgelehnt|fehlgeschlagen)|rechnungsdaten aktualisieren|(zahlungs|konto|bank)(daten|informationen|angaben) (aktualisieren|best[aä]tigen|[üu]berpr[üu]fen)|[üu]berpr[üu]fen sie ihre (zahlungs|konto|bank)daten|aktualisieren sie ihre (zahlungs|konto|bank)?(daten|informationen|angaben)|your (account|mailbox|email) (has been|will be) (suspended|locked|deactivated|disabled|closed)|password (will )?expires? (today|soon|in)|email quota|mailbox (is )?full|verify your email (address|account)|cuenta (ha sido |será |sera )?(suspendida|bloqueada|desactivada)|verifi(ca|que) (tu|su) cuenta|conta (foi |será )?(suspensa|bloqueada)|verifi(que|car) (sua|a sua) conta|compte (a été |sera )?(suspendu|bloqué|désactivé)|vérifie[rz]? (votre|ton) compte|abonnement a été suspendu|(best[aä]tigen|[üu]berpr[üu]fen|aktualisieren|verifizieren) sie ihre (pers[öo]nlichen )?daten|daten jetzt (best[aä]tigen|aktualisieren|verifizieren)/i;

function isPagePath(url: string): boolean {
  try {
    return /\.html?$/i.test(new URL(url.startsWith('//') ? `https:${url}` : url).pathname);
  } catch {
    return false;
  }
}

/** Endings that only public authorities can register, such as nta.go.jp, service.gov.uk or irs.gov. */
const AUTHORITY_DOMAIN = /^(?:[a-z0-9-]+\.)+(?:go\.(?:jp|kr|th|id)|gov(?:\.[a-z]{2})?|gouv\.fr|gob\.[a-z]{2}|gv\.at|admin\.ch|europa\.eu)$/i;

/**
 * A path that is nothing but an authority's domain, as in "https://name.example/abc.go.jp", makes the address look like
 * that authority's. Archives and scanners put whole addresses or further folders in front, so they do not match.
 */
function pathAuthorityOf(url: string, host: string): string | null {
  const name = new URL(url.startsWith('//') ? `https:${url}` : url).pathname.slice(1).replace(/\/$/, '').toLowerCase();
  return AUTHORITY_DOMAIN.test(name) && !AUTHORITY_DOMAIN.test(host) ? name : null;
}

function linkOf(url: string, visibleText: string | null): MailLink | null {
  const host = hostOf(url);
  if (!host) return null;
  const redirectHost = hiddenPublicHost(url, host);
  const pathAuthority = pathAuthorityOf(url, host);
  return {
    host,
    visibleText,
    ...(isPagePath(url) ? { page: true as const } : {}),
    ...(redirectHost ? { redirectHost } : {}),
    ...(pathAuthority ? { pathAuthority } : {}),
    ...(GOOGLE_REDIRECT.test(url) ? { googleRedirect: true as const } : {}),
    ...(isStoredUnsubscribe(url, host, visibleText) ? { storedUnsubscribe: true as const } : {}),
  };
}

/**
 * Unsubscribing takes a server that runs code. File storage only shows a file, so a sender who links there for it does
 * not mean it. Measured on 2026-12-25: 152 of 741 private spam emails and 4 of 26 new ones, none of 1872 legitimate or
 * 4404 public legitimate emails. No email changed its level.
 */
function isStoredUnsubscribe(url: string, host: string, visibleText: string | null): boolean {
  return (matchesHost(host, FILE_STORAGE_HOSTS) || BUCKET_HOST_PATTERN.test(host)) && UNSUBSCRIBE_WORD.test(`${url} ${visibleText ?? ''}`);
}

function isPublicHost(host: string): boolean {
  return matchesHost(host, PUBLIC_FILE_HOSTS) || BUCKET_HOST_PATTERN.test(host) || IPFS_HOST_PATTERN.test(host);
}

/** Multiple unrelated senders can use the same delivery, storage or short-link service. */
export function isSharedDestination(host: string): boolean {
  const domain = baseDomain(host);
  return isPublicHost(host) || matchesHost(host, SHORTENERS) || DELIVERY_DOMAINS.has(domain)
    || SENDING_PLATFORMS.includes(domain) || FREEMAIL_DOMAINS.has(domain)
    || matchesHost(host, ['google.com', 'googleapis.com', 'amazonaws.com', 'cloudfront.net', 'azure.com',
      'microsoft.com', 'office.com', 'facebook.com', 'instagram.com', 'linkedin.com', 'youtube.com', 'x.com', 'twitter.com']);
}

/**
 * Free hosting that a link reaches through another site, as in an ad server's "?ds_dest_url=//name.web.app". Other
 * targets do not count, as newsletters pass their own addresses to their click counters all the time.
 * Added on 2026-12-25 after a fake Uber email: none of 4404 legitimate public emails.
 */
function hiddenPublicHost(url: string, host: string): string | null {
  if (!url.includes('?')) return null;
  const parsed = new URL(url.startsWith('//') ? `https:${url}` : url);
  for (const value of parsed.searchParams.values()) {
    const target = /^(?:https?:)?\/\//i.test(value) ? hostOf(value) : null;
    if (target && isPublicHost(target) && baseDomain(target) !== baseDomain(host)) return target;
  }
  // For deeper redirects require a hosted HTML page. A shared document or an
  // image inside a tracking link is too common to count as a new signal.
  if (/%(?:25)?2f|\/\//i.test(parsed.search)) {
    for (const target of embeddedTargets(parsed)) {
      const name = target.hostname.replace(/\.$/, '');
      if (/\.html?$/i.test(target.pathname) && isPublicHost(name) && baseDomain(name) !== baseDomain(host)) return name;
    }
  }
  return null;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url.startsWith('//') ? `https:${url}` : url).hostname.toLowerCase().replace(/\.$/, '') || null;
  } catch {
    return null;
  }
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
}

export function extractLinks(html: string | null, text: string | null): MailLink[] {
  const links: MailLink[] = [];
  if (html) {
    // Quoted values may hold ">", and only an attribute named exactly href counts, not data-href in front of it.
    for (const match of html.matchAll(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a\s*>/gi)) {
      const href = attributeOf(match[1], 'href')?.trim().replace(/&amp;/gi, '&');
      if (!href || !/^(https?:)?\/\//i.test(href)) continue;
      const link = linkOf(href, stripTags(match[2]));
      if (link) links.push(link);
    }
  }
  if (text) {
    // Typographic quotes end an address too: in „https://www.amazon.de“ the closing one would become part of the host.
    for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"')\]„“”‚‘’«»]+/gi)) {
      const link = linkOf(match[0], null);
      if (link) links.push(link);
    }
  }
  return links;
}

/**
 * Image search previews, and logo files at Wikimedia. A company loads its logo from its own server.
 * Measured on 2026-12-25: 11 of 741 private spam emails, none of 1872 legitimate ones, and 7 of 23 new spam emails, among them fake bank, car dealer and Doctolib emails.
 */
const IMAGE_SEARCH_HOST = /^(?:tse\d+(?:\.mm|\.explicit)?\.bing\.(?:net|com)|encrypted-tbn\d\.(?:gstatic|google)\.com)$/;
const WIKIMEDIA_IMAGE_HOST = /^(?:upload|thumb)\.wikimedia\.org$/;
/** Google Alerts, Microsoft and Wikimedia emails show such images themselves. */
const IMAGE_SEARCH_OWNERS = new Set(['google.com', 'youtube.com', 'microsoft.com', 'bing.com', 'msn.com', 'wikimedia.org', 'wikipedia.org']);

function borrowedLogoHost(html: string | null, fromDomain: string | null): string | null {
  if (!html || (fromDomain && IMAGE_SEARCH_OWNERS.has(baseDomain(fromDomain)))) return null;
  for (const [, quoted, single, bare] of html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const url = (quoted ?? single ?? bare).trim();
    const host = hostOf(url);
    if (host && (IMAGE_SEARCH_HOST.test(host) || (WIKIMEDIA_IMAGE_HOST.test(host) && /logo/i.test(url)))) return host;
  }
  return null;
}

function visibleDomain(text: string | null): string | null {
  if (!text) return null;
  const match = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/\s]|$)/i.exec(text);
  // "2.Set of memory" starts like a domain, but no domain looks like this.
  if (!match || /^\d+\.[^.]+$/.test(match[1])) return null;
  return match[1].toLowerCase();
}

/**
 * Letters that look alike in many fonts, as in "OpenAl" with a small L or "PayPa1", and Cyrillic or Greek letters that
 * look like Latin ones, as in "РауРаІ" written without a single Latin letter.
 */
const LOOKALIKES: Record<string, string> = {
  a: '[aаα]',
  c: '[cсϲ]',
  e: '[eеε]',
  h: '[hһ]',
  i: '[il1|іӏι]',
  j: '[jј]',
  k: '[kкκ]',
  l: '[il1|іӏι]',
  m: '(?:m|rn)',
  o: '[o0оο]',
  p: '[pрρ]',
  s: '[sѕ]',
  x: '[xхχ]',
  y: '[yуү]',
};

function lookalikePattern(brand: string): string {
  return [...brand].map((char) => LOOKALIKES[char] ?? char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
}

/** Some senders put the markup into the text itself, where it arrives escaped. */
function splitsWords(html: string, text: string): boolean {
  const unescaped = html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return [unescaped, text].some((source) => (source.match(HIDDEN_SPLIT)?.length ?? 0) >= HIDDEN_SPLIT_MINIMUM);
}

/** Latin letters without their accents, so that "Ļedger" reads as Ledger. Japanese and Cyrillic marks stay. */
function withoutAccents(text: string): string {
  return text.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC');
}

/** The bank ING is too common as letters, as in "Dipl.-Ing.", so only a sender named exactly like this counts. */
const ING_DOMAIN_PATTERN = /^ing(?:-diba)?\./;

function mentionsBrand(displayName: string, brand: string): boolean {
  // Word boundaries do not exist in Japanese text.
  if (/^[^\x00-\x7F]+$|[\u3040-\u30ff\u4e00-\u9fff]/.test(brand)) return displayName.toLowerCase().includes(brand);
  return new RegExp(`(^|[^\\p{L}\\p{N}])${lookalikePattern(brand)}($|[^\\p{L}\\p{N}])`, 'iu').test(displayName);
}

function isBrandDomain({ name, domains, manyDomains }: Brand, fromBase: string): boolean {
  if (domains.includes(fromBase)) return true;
  const forms = [name.replace(' ', ''), name.replace(' ', '-')];
  const label = fromBase.split('.')[0];
  return manyDomains ? forms.some((form) => fromBase.includes(form)) : forms.includes(label);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The lower-case part before the @ of the recipient's address, used as if it were a name: "Guten Abend trinklein",
 * "trinklein Pillen Pharma" or "zodrik 様". Real senders know the name and capitalise it.
 * Measured on 2026-11-11: 46 of 262 private spam emails (13 of them held out while writing the rule) and 342 in the public
 * collections, mostly Nazario, none of 1872 legitimate emails or 5149 Apache list emails. Mailing lists are left out, as
 * they greet a list by its address.
 */
function localPartAsName(subject: string, bodyText: string, recipientAddresses: string[]): string | null {
  const text = `${subject}\n${bodyText.slice(0, 600)}`;
  for (const address of recipientAddresses) {
    const local = address.split('@')[0];
    if (!/^[a-z][a-z.-]{3,}$/.test(local)) continue;
    const name = escapeRegExp(local);
    // Only the greeting may start with a capital letter, the name must stay in lower case.
    const greeted = new RegExp(`(?:^|[\\s,])(?:[Hh]allo|[Hh]i|[Hh]ey|[Gg]uten (?:[Tt]ag|[Mm]orgen|[Aa]bend)|[Ll]iebe[rs]?|[Dd]ear|[Hh]ello)\\s+${name}\\b|^${name}[\\s,:]`, 'm');
    const inSubject = new RegExp(`(?:^|\\s)${name}\\s+\\p{L}`, 'u');
    if (greeted.test(text) || inSubject.test(subject)) return local;
  }
  return null;
}

/**
 * The name of the recipient's own domain in the sender's name, such as "Example IT Service" from another domain.
 * Scams pose as the recipient's IT or HR department this way. Measured on 2026-11-04: 139 of 481 phishing emails
 * in the Nazario corpus, none of the owner's 1872 legitimate emails.
 */
function recipientOrgInName(fromName: string, fromDomain: string | null, recipientAddresses: string[]): string | null {
  if (!fromDomain) return null;
  const fromBase = baseDomain(fromDomain);
  const recipientBases = [...new Set(recipientAddresses.map((address) => baseDomain(address.split('@').at(-1) ?? '')))];
  if (recipientBases.includes(fromBase)) return null;
  for (const base of recipientBases) {
    const name = base.split('.')[0];
    if (name.length < ORG_NAME_MINIMUM || !mentionsBrand(fromName, escapeRegExp(name))) continue;
    // A provider writes to its own mail customers from its main domain, such as Telekom to t-online.de.
    if (BRANDS.some((brand) => brand.domains.includes(base) && isBrandDomain(brand, fromBase))) continue;
    return name;
  }
  return null;
}

/** A link base domain that is the sender's own, or carries the same name, such as firma.de and firma-shop.com. */
function isOwnOrSameNamed(linkBase: string, fromBase: string): boolean {
  if (linkBase === fromBase) return true;
  const link = linkBase.split('.')[0];
  const from = fromBase.split('.')[0];
  return link.length >= 4 && from.length >= 4 && (link.includes(from) || from.includes(link));
}

function isRecipientDomain(domain: string, recipientAddresses: string[]): boolean {
  const base = baseDomain(domain);
  return recipientAddresses.some((address) => baseDomain(address.split('@').at(-1) ?? '') === base);
}

function matchesHost(host: string, domains: string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/** Whether most of the text is in another script, and whether that is mostly Cyrillic, which some readers use themselves. */
function foreignScript(text: string): 'cyrillic' | 'other' | null {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const foreign = text.match(FOREIGN_SCRIPT)?.length ?? 0;
  if (letters === 0 || foreign / letters < FOREIGN_SCRIPT_SHARE) return null;
  const cyrillic = text.match(CYRILLIC)?.length ?? 0;
  return (foreign - cyrillic) / letters < FOREIGN_SCRIPT_SHARE ? 'cyrillic' : 'other';
}

// Shops can mention DHL delivery, an order total and their own checkout in the same email.
// Require a specific delivery charge or payment confirmation for generic checkout labels.
function dhlPaymentRequest(text: string): boolean {
  return /sendungsverfolgung|zustellung|nachzahlung|zollgebühr/i.test(text)
    && /(?:zahlung|gebühr).{0,45}\b\d{1,5}(?:[.,]\d{2})?\s*(?:€|eur\b)/i.test(text)
    && /nachzahlung|(?:zoll|zustell|liefer|lager)gebühr|erneute zustellung|bestätigen sie (?:bitte )?(?:die |ihre )?zahlung|zahlung.{0,30}(?:bestätigen|für die zustellung)/i.test(text);
}

// Match the action itself. Legal links in the footer neither trigger nor excuse it.
function externalBrandAction(words: string, html: string | null): Finding | undefined {
  if (!html) return;
  const text = normalizeActionText(words);
  const rules = [
    { brand: 'BahnBonus', domains: ['bahn.de', 'bahnbonus.de', 'deutschebahn.com'], mention: /\bbahn[ -]?bonus\b/i,
      request: /verf[äa]ll|ablauf|(?:laufen|läuft).{0,30}ab\b/i.test(text),
      label: /^(?:jetzt )?(?:meine )?(?:(?:bahnbonus[- ]?)?punkte (?:jetzt )?(?:einlösen|sichern)|prämien? (?:jetzt )?(?:auswählen|einlösen))$/i },
    { brand: 'DHL', domains: ['dhl.de', 'dhl.com', 'deutschepost.de'], mention: /\bdhl\b/i,
      request: dhlPaymentRequest(text),
      label: /^(?:weiter zur bestätigung|(?:jetzt )?(?:bezahlen|zahlen)|(?:weiter )?zur zahlung|(?:nach)?zahlung (?:jetzt )?(?:bestätigen|abschließen)|(?:zoll)?gebühr bezahlen)$/i },
    { brand: 'N26', domains: ['n26.com', 'n26.de'], mention: /\bn\s?26\b/i,
      request: /identität.{0,40}(?:prüfen|bestätigen|verifizieren)|(?:prüfen|bestätigen|verifizieren).{0,40}identität/i.test(text),
      label: /^(?:zum kundenportal|(?:jetzt )?(?:meine )?identität (?:jetzt )?(?:bestätigen|überprüfen|verifizieren)|jetzt bestätigen)$/i },
    // The sender's name in this email says only "Aktualisierung", so the brand list cannot catch it.
    { brand: 'Easybank', domains: ['easybank.at', 'easybank.de', 'bawag.at', 'bawaggroup.com'], mention: /\beasy[ -]?bank\b/i,
      request: /\b2fa\b|zwei[- ]faktor/i.test(text),
      label: /^(?:jetzt )?(?:2fa|zwei[- ]faktor[- ]authentifizierung) (?:jetzt )?(?:aktivieren|einrichten)$/i },
  ];
  const applicable = rules.filter(rule => rule.mention.test(text)
    && (rule.request || rule.mention.test(text.replace(/https?:\/\/\S+/gi, ' '))));
  if (!applicable.length) return;
  for (const { label, href } of htmlActions(html)) {
    const rule = applicable.find(entry => entry.label.test(label));
    if (!rule) continue;
    const url = httpUrl(href);
    if (!url) continue;
    const outer = url.hostname.replace(/\.$/, '');
    // Without an explicit request require a lookalike, not just another domain.
    const suspect = (host: string) => !matchesHost(host, rule.domains)
      && (rule.request || imitatesDomain(host, rule.domains));
    // An official URL inside an untrusted link must never clear the outer host.
    const embedded = [...embeddedTargets(url)].map(target => target.hostname.replace(/\.$/, '')).find(suspect);
    const host = embedded ?? (suspect(outer) ? outer : undefined);
    if (!host) continue;
    const params: Record<string, string> = { brand: rule.brand, action: label, host };
    if (host !== outer) params.via = outer;
    return { code: 'external-brand-action', severity: 'warning', params };
  }
}

// A free mailbox or an outsourced newsletter link alone is not suspicious.
function datingPromotion(context: MailContext, text: string, links: MailLink[]): Finding | undefined {
  if (context.isList || context.hasReplyHeaders || !context.fromDomain || !FREEMAIL_DOMAINS.has(context.fromDomain)) return;
  const body = text.replace(/\s+/g, ' ').toLowerCase();
  if (!/\b(?:neue kontakte|neue menschen|partnersuche|dating|singles)\b/.test(body)) return;
  // Require the advertised name in the pitch as well as on the button.
  const services = new Set(Array.from(body.matchAll(/([\p{L}\d-]{4,48}) (?:kennenlernen|kennenzulernen|ausprobieren)\b/gu), m => m[1]));
  if (!services.size) return;

  const unsubscribe = new Set(links.filter(link => /\b(?:abmelden|abbestellen|unsubscribe)\b/i.test(link.visibleText ?? ''))
    .map(link => baseDomain(link.host)));
  if (!unsubscribe.size) return;
  for (const { host, visibleText } of links) {
    const service = /^([\p{L}\d-]{4,48}) entdecken$/iu.exec(visibleText ?? '')?.[1];
    if (!service || !services.has(service.toLowerCase()) || /^(jetzt|mehr|hier|neuheiten|menschen|kontakte)$/i.test(service)) continue;
    const domain = baseDomain(host);
    if (!unsubscribe.has(domain) || domain === context.fromDomain) continue;
    const name = service.toLowerCase().replace(/-/g, '');
    if (domain.split('.')[0].replace(/-/g, '').includes(name)) continue;
    return { code: 'dating-promotion', severity: 'warning', params: { service, host, sender: context.fromDomain } };
  }
}

// The second kind of dating spam names no service and offers no way to unsubscribe: photos and buttons such as "Chatte jetzt",
// all to one unrelated site. Added on 2026-12-28 after a private spam email that was really sent through Gmail.
const FLIRT_BUTTON = /(?:^|[^\p{L}])(?:chatte jetzt|jetzt (?:chatten|flirten)|flirte (?:jetzt|noch heute)|(?:chat|flirt) now)(?![\p{L}])/iu;
const FLIRT_TOPIC = /(?:^|[^\p{L}])(?:flirt\p{L}*|singles|dating|bekanntschaft(?:en)?|partnersuche)(?![\p{L}])/iu;

function flirtPromotion(context: MailContext, words: string, links: MailLink[]): Finding | undefined {
  if (context.isList || context.hasReplyHeaders || !context.fromDomain || !FREEMAIL_DOMAINS.has(context.fromDomain)) return;
  if (new Set(links.map((link) => baseDomain(link.host))).size !== 1) return;
  const button = links.find((link) => FLIRT_BUTTON.test(link.visibleText ?? ''));
  if (!button || baseDomain(button.host) === baseDomain(context.fromDomain)) return;
  // The button alone could belong to a support chat.
  if (!FLIRT_TOPIC.test(words)) return;
  return { code: 'dating-promotion', severity: 'warning',
    params: { service: button.visibleText!.slice(0, 60), host: button.host, sender: context.fromDomain, onlyButtons: 'yes' } };
}

function vehicleCatalogue(words: string): boolean {
  const text = words.replace(/\s+/g, ' ');
  return /fahrzeug(?:bestand|verzeichnis|liste|katalog)/i.test(text)
    && /bei interesse.{0,65}(?:wenden|melden|kontakt)|(?:liste|katalog|details).{0,30}auf anfrage/i.test(text)
    && (/insolvenzverwalter|rechtsanwalt|rechtsanwältin/i.test(text)
      || (/verschiedener klassen und baujahre/i.test(text) && /zustandsbewertungen/i.test(text)));
}

function checkHosting(links: MailLink[], findings: Finding[]): void {
  const fileHost = links.find((link) => isPublicHost(link.host))?.host ?? links.find((link) => link.redirectHost)?.redirectHost;
  if (fileHost) {
    // Spam that only links to a web page uploaded to public hosting, measured on 2026-12-18: 635 of 3309 Untroubled emails
    // from September to November 2026 (552 of them rose to many signs), 53 private spam emails, 125 in Nazario and Phishing Pot,
    // none of 1872 legitimate, 5149 Apache list or 13045 Princeton emails.
    const onlyHostedPage = links.every((link) => isPublicHost(link.host)) && links.some((link) => link.page && isPublicHost(link.host));
    findings.push({
      code: 'link-public-host',
      severity: 'note',
      params: {
        host: links.find((link) => link.storedUnsubscribe)?.host ?? fileHost,
        ...(onlyHostedPage ? { onlyHostedPage: 'yes' } : {}),
        ...(links.some((link) => link.storedUnsubscribe) ? { storedUnsubscribe: 'yes' } : {}),
      },
    });
  }
}

function checkEndings(links: MailLink[], findings: Finding[], fromDomain: string | null): void {
  const riskyDomain = [fromDomain, ...links.map((link) => link.host)].find((domain) => domain && RISKY_TLDS.has(domain.toLowerCase().split('.').at(-1) ?? ''));
  if (riskyDomain) {
    findings.push({
      code: 'risky-tld',
      severity: 'note',
      params: { domain: riskyDomain },
    });
  }
}

function checkAuthorityPath(links: MailLink[], findings: Finding[]): void {
  const authorityLink = links.find((link) => link.pathAuthority);
  if (authorityLink?.pathAuthority) {
    findings.push({
      code: 'link-path-authority',
      severity: 'warning',
      params: { shown: authorityLink.pathAuthority, host: authorityLink.host },
    });
  }
}

function checkLinkHosts(links: MailLink[], findings: Finding[]): void {
  // Loopback and private addresses cannot host a page for strangers. Measured on 2026-11-05: 7 links to 127.0.0.1
  // in Apache developer emails, none of the 23 IP links in public spam and phishing.
  const ipLink = links.find((link) => /^(\d{1,3}\.){3}\d{1,3}$|^\[/.test(link.host) && !PRIVATE_IP.test(link.host));
  if (ipLink) {
    findings.push({
      code: 'link-ip-host',
      severity: 'warning',
      params: { host: ipLink.host },
    });
  }

  const punycode = links.find((link) => link.host.split('.').some((label) => label.startsWith('xn--')));
  if (punycode) {
    findings.push({
      code: 'link-punycode',
      severity: 'note',
      params: { host: punycode.host },
    });
  }

  const shortener = links.find((link) => matchesHost(link.host, SHORTENERS) || link.googleRedirect);
  if (shortener) {
    findings.push({
      code: 'link-shortener',
      severity: 'warning',
      params: { host: shortener.host },
    });
  }
}

/** Check QR web addresses in isolation. Never treat a QR payload as message text or HTML. */
export function qrLinkFindings(urls: URL[]): Finding[] {
  const links = urls.map(url => linkOf(url.href, null)).filter((link): link is MailLink => link !== null);
  const findings: Finding[] = [];
  checkHosting(links, findings);
  checkEndings(links, findings, null);
  checkAuthorityPath(links, findings);
  checkLinkHosts(links, findings);
  return findings;
}

export function findContentIssues(content: MailContent, context: MailContext): Finding[] {
  const findings: Finding[] = [];
  const links = extractLinks(content.bodyHtml, content.bodyText);
  const { fromDomain } = context;
  const fromName = context.fromName.replace(HIDDEN_ALL, '');
  const subject = (content.subject ?? '').replace(HIDDEN_ALL, '');
  const bodyWithoutLinks = (content.bodyText ?? '').replace(/https?:\/\/\S+/g, ' ');

  const hiddenInBody = bodyWithoutLinks.match(HIDDEN_IN_BODY)?.length ?? 0;
  const bodyLetters = bodyWithoutLinks.match(/\p{L}/gu)?.length ?? 0;
  // Nobody else can sign with such a domain, and some big senders do pad their emails with these characters.
  const signedByBrand = Boolean(context.signedBySender && fromDomain && BRANDS.some((brand) => !brand.manyDomains && isBrandDomain(brand, baseDomain(fromDomain))));
  if (
    HIDDEN_IN_LINE.test(context.fromName) ||
    TEXT_DIRECTION_OVERRIDE.test(context.fromName) ||
    TEXT_DIRECTION_OVERRIDE.test(content.subject ?? '') ||
    HIDDEN_IN_SUBJECT.test(content.subject ?? '') && !signedByBrand ||
    (!signedByBrand && hiddenInBody >= HIDDEN_BODY_MINIMUM && hiddenInBody / bodyLetters > HIDDEN_BODY_DENSITY) ||
    splitsWords(content.bodyHtml ?? '', content.bodyText ?? '')
  ) {
    findings.push({
      code: 'hidden-characters',
      severity: 'warning',
    });
  }

  const readText = `${fromName}\n${subject}\n${bodyWithoutLinks}`;
  const smallCapitals = (readText.match(SMALL_CAPITALS) ?? []).join('').length;
  if ((readText.match(STYLED_LETTERS)?.length ?? 0) + smallCapitals >= STYLED_LETTERS_MINIMUM) {
    findings.push({
      code: 'styled-letters',
      severity: 'warning',
    });
  }

  if (UNFILLED_PLACEHOLDER.test(`${fromName}\n${subject}`) || context.headerPlaceholder) {
    findings.push({
      code: 'unfilled-placeholder',
      severity: 'warning',
    });
  }

  if (GARBLED_TEXT.test(fromName)) {
    findings.push({
      code: 'garbled-sender-name',
      severity: 'note',
    });
  }

  if (FAKE_REPLY_PATTERN.test(subject) && !context.hasReplyHeaders) {
    findings.push({
      code: 'fake-reply',
      severity: 'note',
    });
  }

  const recipientInSubject = context.recipientAddresses.some((address) => subject.toLowerCase().includes(address.toLowerCase()));
  if (recipientInSubject) {
    findings.push({
      code: 'address-in-subject',
      severity: 'note',
    });
  }

  // Measured on 2026-11-04: 64 of 481 phishing emails in the Nazario corpus, 2 of 1872 legitimate emails of the owner.
  const addresses = context.recipientAddresses.map(escapeRegExp).join('|');
  if (addresses && new RegExp(`(?:^|[^\\p{L}])${GREETING_PATTERN}\\s*,?\\s*(?:${addresses})`, 'iu').test(content.bodyText ?? '')) {
    findings.push({
      code: 'address-greeting',
      severity: 'note',
    });
  }

  const localName = context.isList ? null : localPartAsName(content.subject ?? '', content.bodyText ?? '', context.recipientAddresses);
  if (localName) {
    findings.push({
      code: 'local-part-as-name',
      severity: 'warning',
      params: { name: localName },
    });
  }

  const orgName = recipientOrgInName(fromName, fromDomain, context.recipientAddresses);
  if (orgName) {
    findings.push({
      code: 'recipient-org-in-name',
      severity: 'warning',
      params: { name: orgName, domain: fromDomain ?? '' },
    });
  }

  const signedByPlatform = Boolean(context.signedBySender && fromDomain && SENDING_PLATFORMS.includes(baseDomain(fromDomain)));

  if (context.fromAddress && BULK_ADDRESS_PATTERN.test(context.fromAddress) && !signedByPlatform) {
    findings.push({
      code: 'bulk-sender-address',
      severity: 'note',
    });
  }

  const fromBaseDomain = fromDomain ? baseDomain(fromDomain) : '';
  if (RANDOM_LABEL_PATTERN.test(fromBaseDomain.split('.')[0])) {
    findings.push({
      code: 'random-sender-domain',
      severity: 'note',
      params: { domain: fromBaseDomain },
    });
  }

  const nameDomain = NAME_DOMAIN.exec(fromName)?.[1];
  if (nameDomain && fromDomain && baseDomain(nameDomain) !== baseDomain(fromDomain) && !signedByPlatform) {
    findings.push({
      code: 'display-name-domain',
      severity: 'note',
      params: { shown: nameDomain, domain: fromDomain },
    });
  }

  checkHosting(links, findings);

  const mixedInText = `${subject}
${bodyWithoutLinks}`.match(MIXED_SCRIPT_WORD)?.length ?? 0;
  if ((fromName.match(MIXED_SCRIPT_WORD)?.length ?? 0) > 0 || mixedInText >= MIXED_SCRIPT_BODY_MINIMUM) {
    findings.push({
      code: 'mixed-script-words',
      severity: 'warning',
    });
  }

  checkEndings(links, findings, fromDomain);

  // A signed brand or sending platform may well write as its account or security team.
  if (fromDomain && ROLE_NAME_PATTERN.test(fromName) && !signedByBrand && !signedByPlatform && !isRecipientDomain(fromDomain, context.recipientAddresses)) {
    findings.push({
      code: 'role-name-external',
      severity: 'warning',
      params: { domain: fromDomain },
    });
  }

  checkAuthorityPath(links, findings);

  const script = foreignScript(bodyWithoutLinks);
  if (script) {
    findings.push({
      code: 'foreign-script',
      severity: 'note',
      params: { script },
    });
  }

  const logoHost = context.isList ? null : borrowedLogoHost(content.bodyHtml, fromDomain);
  if (logoHost) {
    findings.push({ code: 'borrowed-logo', severity: 'warning', params: { host: logoHost } });
  }

  const words = `${subject}\n${content.bodyText ?? ''}`;
  const action = externalBrandAction(words, content.bodyHtml);
  if (action) findings.push(action);
  const promotion = datingPromotion(context, bodyWithoutLinks, links) ?? flirtPromotion(context, `${subject}\n${bodyWithoutLinks}`, links);
  if (promotion) findings.push(promotion);
  if (WINDFALL_PATTERN.test(words) && LARGE_AMOUNT_PATTERN.test(words) && !GAMBLING_NOTICE.test(words)) {
    findings.push({
      code: 'windfall-promise',
      severity: 'warning',
    });
  }
  if (GIFT_PATTERN.test(words) && SHIPPING_FEE_PATTERN.test(words)) {
    findings.push({
      code: 'gift-shipping-fee',
      severity: 'warning',
    });
  }
  const hiddenRandomText = hidesRandomText(content.bodyHtml ?? '');
  if (hiddenRandomText || FILLER_SPACER_PATTERN.test(content.bodyHtml ?? '')) {
    findings.push({
      code: 'hidden-filler-text',
      severity: 'warning',
      ...(hiddenRandomText ? { params: { randomText: 'yes' } } : {}),
    });
  }
  if (vehicleCatalogue(words)) {
    findings.push({ code: 'vehicle-catalogue', severity: 'warning' });
  } else if (LIQUIDATION_PATTERN.test(words)) {
    findings.push({
      code: 'liquidation-offer',
      severity: 'warning',
    });
  }
  const sideload = links.length > 0 ? SIDELOAD_PATTERN.exec(words) : null;
  if (sideload && !SIDELOAD_WARNING.test(words.slice(Math.max(0, sideload.index - 60), sideload.index + sideload[0].length + 30))) {
    findings.push({
      code: 'app-sideload',
      severity: 'warning',
    });
  }
  if (
    EXTORTION_PAYMENT_PATTERN.test(words) &&
    EXTORTION_WALLET_PATTERN.test(words) &&
    EXTORTION_THREAT_PATTERNS.filter((pattern) => pattern.test(words)).length >= EXTORTION_MIN_THREATS
  ) {
    findings.push({
      code: 'extortion-threat',
      severity: 'warning',
    });
  }
  if (CRYPTO_RECOVERY_PATTERN.test(words)) {
    findings.push({
      code: 'crypto-recovery',
      severity: 'warning',
    });
  }
  const replyAddress = context.isList ? null : freemailReplyInBody(content.bodyText ?? '', context.fromDomain);
  if (replyAddress) {
    findings.push({
      code: 'reply-freemail-in-body',
      severity: 'warning',
      params: { address: replyAddress },
    });
  }
  if (ADVERTORIAL_PATTERN.test(words)) {
    findings.push({
      code: 'advertorial',
      severity: 'note',
    });
  }
  if (PLAIN_PASSWORD_PATTERN.test(content.bodyText ?? '')) {
    findings.push({
      code: 'plain-password',
      severity: 'note',
    });
  }

  const mismatch = links.find((link) => {
    const shown = visibleDomain(link.visibleText);
    // The same name on another ending, such as dpd.de and dpd.com, is one company.
    return shown !== null && baseDomain(shown).split('.')[0] !== baseDomain(link.host).split('.')[0];
  });
  if (mismatch) {
    findings.push({
      code: context.signedBySender ? 'link-text-signed-sender' : 'link-text-mismatch',
      severity: 'note',
      params: { shown: visibleDomain(mismatch.visibleText) ?? '', host: mismatch.host },
    });
  }

  checkLinkHosts(links, findings);

  if (fromDomain) {
    const fromBase = baseDomain(fromDomain);
    const sentThroughBrand = (entry: Brand): boolean =>
      Boolean(context.signedBySender) && SENT_THROUGH_PATTERN.test(fromName) && links.some((link) => isBrandDomain(entry, baseDomain(link.host)));
    const plainName = withoutAccents(fromName);
    const brand = BRANDS.find((entry) => (mentionsBrand(fromName, entry.name) || mentionsBrand(plainName, entry.name))
      && !isBrandDomain(entry, fromBase) && !sentThroughBrand(entry))?.name
      ?? (fromName.trim() === 'ING' && !ING_DOMAIN_PATTERN.test(fromBase) ? 'ING' : undefined);
    if (brand) {
      findings.push({
        code: 'brand-impersonation',
        severity: 'warning',
        params: { brand, domain: fromDomain },
      });
    }
    // A brand's own domain in From that no check confirms. Without any check results nothing can be said.
    const results = [context.authentication?.spf, context.authentication?.dkim, context.authentication?.dmarc];
    if (results.some(Boolean) && !results.some((result) => result?.result === 'pass')
      && BRANDS.some((entry) => entry.domains.includes(fromBase) || fromBase.split('.')[0] === entry.name)) {
      findings.push({
        code: 'brand-domain-unverified',
        severity: 'warning',
        params: { domain: fromDomain },
      });
    }
  }

  const accountParams = fromDomain ? externalAccountActions(content, fromDomain, context.recipientAddresses) : {};
  const callbackBrand = fromDomain && unexpectedChargeCallback(content, (name) => {
    const entry = BRANDS.find((brand) => brand.name === name);
    return !entry || isBrandDomain(entry, baseDomain(fromDomain));
  });
  if (callbackBrand) accountParams.callbackBrand = callbackBrand;
  const specificAccountRisk = Object.keys(accountParams).length > 0;
  const accountRequest = links.length > 0 && (CREDENTIAL_PATTERN.test(words) || STORAGE_ALERT_PATTERN.test(words));
  if (specificAccountRisk || accountRequest) {
    // The trusted own-link exception applies only to the generic account notice.
    if (!specificAccountRisk && context.signedBySender && fromDomain
      && links.some((link) => isOwnOrSameNamed(baseDomain(link.host), baseDomain(fromDomain)))) {
      accountParams.signedOwnLink = 'yes';
    }
    findings.push({
      code: 'credential-request',
      severity: 'note',
      ...(specificAccountRisk || accountParams.signedOwnLink ? { params: accountParams } : {}),
    });
  }

  // A signed sender can stand behind its receipts and terms in HTML. Programs stay risky from anyone.
  const risky = content.attachmentNames.find((name) => {
    const extension = name.toLowerCase().split('.').at(-1) ?? '';
    return RISKY_EXTENSIONS.has(extension) && !(context.signedBySender && HTML_EXTENSIONS.has(extension));
  });
  if (risky) {
    findings.push({
      code: 'risky-attachment',
      severity: 'warning',
      params: { name: risky },
    });
  }

  return findings;
}
