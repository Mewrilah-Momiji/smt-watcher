import { removeElements } from './htmlScan';

// Read button labels and destinations as text. Never render mail HTML or fetch a link.
const ENTITIES = new Map([
  ['amp', '&'], ['apos', "'"], ['quot', '"'], ['nbsp', ' '], ['lt', '<'], ['gt', '>'],
  ['shy', ''], ['eacute', 'é'], ['agrave', 'à'],
  ['auml', 'ä'], ['ouml', 'ö'], ['uuml', 'ü'], ['szlig', 'ß'], ['euro', '€'],
  ['Auml', 'Ä'], ['Ouml', 'Ö'], ['Uuml', 'Ü'], ['ensp', ' '], ['emsp', ' '], ['thinsp', ' '],
  ['raquo', '»'], ['laquo', '«'], ['rarr', '→'], ['rArr', '⇒'], ['rsaquo', '›'], ['hellip', '…'],
]);

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    if (!name.startsWith('#')) return ENTITIES.get(name) ?? entity;
    const hex = name[1].toLowerCase() === 'x';
    const code = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

export function normalizeActionText(text: string): string {
  return decodeEntities(text).normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}

export function httpUrl(href: string): URL | null {
  try {
    const value = decodeEntities(href).trim();
    const url = new URL(value.startsWith('//') ? 'https:' + value : value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

/** Only the first exact attribute counts, never data-href or text inside another value. */
export function attributeOf(attributes: string, name: string): string | null {
  for (const match of attributes.matchAll(/([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    if (match[1].toLowerCase() === name) return match[2] ?? match[3] ?? match[4] ?? '';
  }
  return null;
}

function buttonText(text: string): string {
  const label = normalizeActionText(text);
  // Keep the edge match bounded even if an anchor wraps a whole newsletter.
  return label.length > 256 ? label : label.replace(/^[\s\p{P}\p{S}\uFE0F]+|[\s\p{P}\p{S}\uFE0F]+$/gu, '');
}

export function* htmlActions(html: string): Iterable<{ label: string; href: string }> {
  let anchor: { href: string; text: string[]; alt: string[]; aria: string } | undefined;
  const visibleHtml = removeElements(html, ['script', 'style'], '', { comments: true, completeTag: true });
  for (const [token] of visibleHtml.matchAll(/<(?:"[^"]*"|'[^']*'|[^<>"'])*>|[^<]+/g)) {
    if (/^<a\s/i.test(token)) {
      const href = attributeOf(token, 'href');
      anchor = href ? { href, text: [], alt: [], aria: attributeOf(token, 'aria-label') ?? '' } : undefined;
    } else if (/^<\/a\s*>/i.test(token)) {
      if (anchor) {
        // Never let an image label override visible text such as "Impressum".
        const visible = buttonText(anchor.text.join(' '));
        const label = visible || buttonText(anchor.alt.join(' ')) || buttonText(anchor.aria);
        if (label) yield { href: anchor.href, label };
        // Inline tags may also split a single word, e.g. "ein<b>lösen</b>".
        if (visible && anchor.text.length > 1) {
          const joined = buttonText(anchor.text.join(''));
          if (joined && joined !== visible) yield { href: anchor.href, label: joined };
        }
      }
      anchor = undefined;
    } else if (anchor && /^<img\s/i.test(token)) {
      const alt = attributeOf(token, 'alt');
      if (alt) anchor.alt.push(alt);
    } else if (anchor && /^<br\b/i.test(token)) {
      anchor.text.push(' ');
    } else if (anchor && !token.startsWith('<')) {
      anchor.text.push(token);
    }
  }
}
