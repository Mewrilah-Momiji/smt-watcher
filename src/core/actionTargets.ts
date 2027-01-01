// Only inspect explicit HTTP destinations. A callback, logo or campaign tag
// containing a URL does not tell us where the button leads.
const DESTINATION = /^(?:url|u|to|target|dest|destination|redirect|redirect_?url|target_?url|dest_?url|ds_dest_url|next|continue)$/i;
const MAX_LENGTH = 8192;
const MAX_DEPTH = 3;
const MAX_TARGETS = 8;

function destination(value: string): URL | null {
  // URLSearchParams has already decoded one layer. Some trackers encode twice.
  try {
    if (/^(?:https?%3a)?%2f%2f/i.test(value)) value = decodeURIComponent(value);
    if (!/^(?:https?:)?\/\/[^/\\\s]/i.test(value) || /[\s\\]/.test(value)) return null;
    return new URL(value.startsWith('//') ? 'https:' + value : value);
  } catch {
    return null;
  }
}

/** Candidate destinations only. Never fetch them or include their paths or parameters in findings. */
export function* embeddedTargets(root: URL): Iterable<URL> {
  let remaining = MAX_TARGETS;
  function* visit(url: URL, depth: number): Iterable<URL> {
    if (depth >= MAX_DEPTH || !remaining || url.href.length > MAX_LENGTH) return;
    for (const [key, value] of url.searchParams) {
      if (!remaining) return;
      if (!DESTINATION.test(key)) continue;
      remaining--;
      const next = destination(value);
      if (!next) continue;
      yield next;
      yield* visit(next, depth + 1);
    }
  }
  yield* visit(root, 0);
}

// Generate the browser's own ASCII spelling of a single common substitution.
// This also handles a host already written in Punycode without decoding arbitrary IDNs.
const SUBSTITUTIONS: Record<string, string[]> = {
  a: ['а', 'α'], b: ['Ь'], c: ['с'], d: ['ԁ'], e: ['е'], h: ['һ'],
  i: ['1', 'l', 'і'], k: ['к'], l: ['1', 'i', 'ӏ'], m: ['rn'], n: ['п'],
  o: ['0', 'о', 'ο'], p: ['р'], s: ['ѕ'], t: ['т'], u: ['υ'], y: ['у'],
};
const variants = new Map<string, Set<string>>();

function imitations(label: string): Set<string> {
  let result = variants.get(label);
  if (result) return result;
  result = new Set<string>();
  for (let i = 0; i < label.length; i++) {
    for (const replacement of SUBSTITUTIONS[label[i]] ?? []) {
      const changed = label.slice(0, i) + replacement + label.slice(i + 1);
      result.add(new URL('https://' + changed + '.example').hostname.split('.')[0]);
    }
  }
  variants.set(label, result);
  return result;
}

/** Only called for foreign hosts on a matching branded button. */
export function imitatesDomain(host: string, domains: string[]): boolean {
  const labels = host.split('.');
  return domains.some(domain => {
    // An official domain used as a subdomain of another site.
    if (('.' + host + '.').includes('.' + domain + '.')) return true;
    const similar = imitations(domain.split('.')[0]);
    return labels.some(label => similar.has(label));
  });
}
