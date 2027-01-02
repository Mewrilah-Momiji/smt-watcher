import { describe, expect, it } from 'vitest';
import { campaignSignal } from '../src/core/campaigns';
import { anchors, breakLines, countHiddenSplits, imageSources, removeElements, replaceTags } from '../src/core/htmlScan';
import { readMail } from '../src/core/readMail';

// The plain patterns say what should be found, but need minutes on a crafted email.
const plain = {
  tags: (html: string) => html.replace(/<[^>]*>/g, ' '),
  lines: (html: string) => html.replace(/<(br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, '\n'),
  elements: (html: string) => html.replace(/<(style|script|head)\b[\s\S]*?<\/\1\s*>/gi, ' '),
  hidden: (html: string) => html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ''),
  anchors: (html: string) => [...html.matchAll(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/a\s*>/gi)].map(m => ({ attributes: m[1], content: m[2] })),
  splits: (html: string) => html.match(/(?:\p{L}|&#\d+;)<(span|font|div|b|i)\b[^>]*style\s*=\s*["'][^"']*(?:display\s*:\s*none|font-size\s*:\s*0(?![.\d]))[^"']*["'][^>]*>[^<]{1,20}<\/\1>(?=\p{L}|&#)/giu)?.length ?? 0,
  images: (html: string) => [...html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map(m => m[1] ?? m[2] ?? m[3]),
};

const PIECES = ['<a', '<A ', ' href=', '</a>', '</a ', '<img', '<IMG ', ' src=', 'src', '=', '"', "'", '>', '<', ' ', '\n', 'x', '/', '<br', '</p', '</div>',
  '<style', '<style>', '</style>', '</STYLE ', '<script>', '</script>', '<head', '<header>', '</head>', '<!--', '-->', '<b>'];

const SPLIT_PIECES = ['a<span ', 'x<b ', '<span', 'style="', "style='", 'style=', 'display:none', 'font-size:0', '">', "'>", '"', '>', 'x', '</span>', '</span>n', '</b>k', '&#1;', 'B<span style="display:none">x</span>n'];

function pieces(seed: number, from = PIECES): string {
  let state = seed;
  let html = '';
  for (let i = 0; i < 30; i++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    html += from[(state >>> 12) % from.length];
  }
  return html;
}

describe('single-pass HTML scans', () => {
  it('count the same hidden snippets as the plain pattern', () => {
    let total = 0;
    for (let seed = 1; seed <= 20_000; seed++) {
      const html = pieces(seed * 7919, SPLIT_PIECES);
      const expected = plain.splits(html);
      total += expected;
      if (countHiddenSplits(html) !== expected) expect.fail(`differs for ${JSON.stringify(html)}`);
    }
    expect(total).toBeGreaterThan(1000);
  });

  it('find the same as the plain patterns on broken HTML', () => {
    for (let seed = 1; seed <= 20_000; seed++) {
      const html = pieces(seed * 7919);
      const found = {
        tags: replaceTags(html), lines: breakLines(html), elements: removeElements(html, ['style', 'script', 'head'], ' '),
        hidden: removeElements(html, ['script', 'style'], '', { comments: true, completeTag: true }),
        anchors: [...anchors(html)], images: [...imageSources(html)], splits: countHiddenSplits(html),
      };
      for (const [name, pattern] of Object.entries(plain)) {
        if (JSON.stringify(found[name as keyof typeof found]) !== JSON.stringify(pattern(html))) expect.fail(`${name} differs for ${JSON.stringify(html)}`);
      }
    }
  });

  it.each(['<img ', '<', '<a ', '<a>', '<a "\'', '<style ', '<script>', '<!--', '<br ', '</a', '<img src ', 'A', '1', 'www.', 'x-', 'a<span style="display:none'])(
    'reads an email made of %j quickly', async (unit) => {
      const body = unit.repeat(Math.ceil(300_000 / unit.length));
      const data = new TextEncoder().encode(`From: a@sender.example\r\nSubject: Test\r\nContent-Type: text/html\r\n\r\n${body}`).buffer as ArrayBuffer;
      const start = performance.now();
      campaignSignal(await readMail('mail.eml', data));
      // Takes well under a second. The plain patterns need more than ten.
      expect(performance.now() - start).toBeLessThan(5000);
    }, 60_000);
});
