// Patterns such as /<[^>]*>/ search to the end of the email again for every "<" if no ">" follows, which takes
// minutes on a crafted email. These functions find the same matches while reading the HTML only once.

/** Applies a replacement whose matches all end with ">". Nothing after the last one can match. */
function upToLastBracket(html: string, replace: (part: string) => string): string {
  const end = html.lastIndexOf('>') + 1;
  return replace(html.slice(0, end)) + html.slice(end);
}

/** Same as html.replace(/<[^>]*>/g, ' '). */
export function replaceTags(html: string): string {
  return upToLastBracket(html, part => part.replace(/<[^>]*>/g, ' '));
}

/** Puts each line break and the end of each block on a new line. */
export function breakLines(html: string): string {
  return upToLastBracket(html, part => part.replace(/<(br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, '\n'));
}

/** Removes the named elements with their content, and comments if asked. An element that is never closed stays. */
export function removeElements(html: string, names: string[], replacement: string, options: { comments?: boolean; completeTag?: boolean } = {}): string {
  const opening = new RegExp(`${options.comments ? '<!--|' : ''}<(${names.join('|')})\\b`, 'gi');
  const unclosed = new Set<string>();
  let result = '';
  let kept = 0;
  for (let match = opening.exec(html); match; match = opening.exec(html)) {
    const name = match[1]?.toLowerCase() ?? '';
    if (unclosed.has(name)) continue;
    let from = opening.lastIndex;
    if (name && options.completeTag) {
      from = html.indexOf('>', from) + 1;
      if (!from) break;
    }
    const closing = name ? new RegExp(`</${name}\\s*>`, 'gi') : /-->/g;
    closing.lastIndex = from;
    if (!closing.exec(html)) {
      unclosed.add(name);
      continue;
    }
    result += html.slice(kept, match.index) + replacement;
    kept = opening.lastIndex = closing.lastIndex;
  }
  return result + html.slice(kept);
}

/** For a position inside a tag, finds the ">" that ends it. Quoted values may hold ">". */
function tagEnds(html: string): (from: number) => number {
  // Starts in front of the same special character share its end, so each one is followed only once.
  const ends = new Map<number, number>();
  const special = /[>"']/g;
  let searched = Infinity;
  let found = -1;
  const next = (from: number): number => {
    if (from >= searched && (found < 0 || from <= found)) return found;
    searched = from;
    special.lastIndex = from;
    found = special.exec(html)?.index ?? -1;
    return found;
  };
  return (from) => {
    const path: number[] = [];
    let at = next(from);
    let end = -1;
    while (at >= 0) {
      const known = ends.get(at);
      if (known !== undefined) {
        end = known;
        break;
      }
      path.push(at);
      if (html[at] === '>') {
        end = at;
        break;
      }
      const quote = html.indexOf(html[at], at + 1);
      if (quote < 0) break;
      special.lastIndex = quote + 1;
      at = special.exec(html)?.index ?? -1;
    }
    for (const position of path) ends.set(position, end);
    return end;
  };
}

/** The attributes and the content of each link that is closed. */
export function* anchors(html: string): Iterable<{ attributes: string; content: string }> {
  let lastClose = -1;
  for (const close of html.matchAll(/<\/a\s*>/gi)) lastClose = close.index;
  const endOf = tagEnds(html);
  const opening = /<a\b/gi;
  const closing = /<\/a\s*>/gi;
  for (let match = opening.exec(html); match && match.index < lastClose; match = opening.exec(html)) {
    const start = opening.lastIndex;
    const end = endOf(start);
    if (end < 0 || end >= lastClose) continue;
    closing.lastIndex = end + 1;
    const close = closing.exec(html)!;
    yield { attributes: html.slice(start, end), content: html.slice(end + 1, close.index) };
    opening.lastIndex = closing.lastIndex;
  }
}

/** The address of each image that has one. */
export function* imageSources(html: string): Iterable<string> {
  const image = /<img\b/gi;
  const source = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  let src: RegExpExecArray | null = null;
  let bracket = -1;
  for (let match = image.exec(html); match; match = image.exec(html)) {
    const start = image.lastIndex;
    if (!src || src.index < start) {
      source.lastIndex = start;
      src = source.exec(html);
      if (!src) return;
    }
    if (bracket < start) {
      bracket = html.indexOf('>', start);
      if (bracket < 0) bracket = html.length;
    }
    // The attribute belongs to a later tag.
    if (src.index > bracket) continue;
    yield src[1] ?? src[2] ?? src[3];
    image.lastIndex = src.index + src[0].length;
  }
}

/**
 * Counts hidden snippets between two letters, as in Ba<span style="display:none">x7</span>nk. Each style attribute
 * is read once: it has to hide its text, and a short text, the closing tag and a letter have to follow.
 */
export function countHiddenSplits(html: string): number {
  const style = /style\s*=\s*["']([^"']*)["']/giu;
  const hiding = /display\s*:\s*none|font-size\s*:\s*0(?![.\d])/iu;
  const snippet = />[^<]{1,20}<\/(span|font|div|b|i)>(?=\p{L}|&#)/iuy;
  const snippets = new Map<string, { style: number; end: number }[]>();
  for (let match = style.exec(html), bracket = -1; match; match = style.exec(html)) {
    const valueEnd = style.lastIndex;
    // A value without its own closing quote can run into the next attribute, which then counts as well.
    style.lastIndex = match.index + 5;
    if (!hiding.test(match[1])) continue;
    if (bracket < valueEnd) bracket = html.indexOf('>', valueEnd);
    if (bracket < 0) break;
    snippet.lastIndex = bracket;
    const name = snippet.exec(html)?.[1].toLowerCase();
    if (!name) continue;
    if (!snippets.has(name)) snippets.set(name, []);
    snippets.get(name)!.push({ style: match.index, end: snippet.lastIndex });
  }
  if (!snippets.size) return 0;

  const opening = /(?:\p{L}|&#\d+;)<(span|font|div|b|i)\b/giu;
  const used = new Map<string, number>();
  let count = 0;
  let bracket = -1;
  for (let match = opening.exec(html); match; match = opening.exec(html)) {
    const name = match[1].toLowerCase();
    const candidates = snippets.get(name);
    if (!candidates) continue;
    const start = opening.lastIndex;
    if (bracket < start) bracket = html.indexOf('>', start);
    if (bracket < 0) break;
    // The last style attribute that starts inside this tag.
    let next = used.get(name) ?? 0;
    while (next < candidates.length && candidates[next].style < bracket) next++;
    used.set(name, next);
    const found = candidates[next - 1];
    if (!found || found.style < start) continue;
    count++;
    opening.lastIndex = found.end;
  }
  return count;
}
