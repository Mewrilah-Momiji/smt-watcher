import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { assess } from '../src/core/assessment';
import { buildReport } from '../src/core/headers';
import { COUNTRIES } from '../src/data/reportingBodies';
import { findingText, getLang, guideTitlePart, LANGS, setLang, t } from '../src/i18n';

afterEach(() => setLang('en'));

describe('findingText', () => {
  it('distinguishes the button host from a possible embedded destination in every language', () => {
    const params = { brand: 'DHL', action: 'Zur Zahlung', via: 'go.dhl.de', host: 'pay.example' };
    for (const lang of LANGS) {
      setLang(lang);
      const { detail } = findingText({ code: 'external-brand-action', severity: 'warning', params });
      expect(detail, lang).toContain(params.via);
      expect(detail, lang).toContain(params.host);
      expect(detail, lang).not.toContain('undefined');
    }
  });

  it.each([
    ['callbackBrand', 'ExampleBrand'],
    ['rejectedPaymentHost', 'payment.example'],
    ['recipientActionHost', 'account.example'],
  ])('localizes the account warning detail for %s in every language', (key, value) => {
    const finding = { code: 'credential-request', severity: 'note' } as const;
    const details = LANGS.map((lang) => {
      setLang(lang);
      const detail = findingText({ ...finding, params: { [key]: value } }).detail;
      expect(detail, lang).toContain(value);
      expect(detail, lang).not.toBe(findingText(finding).detail);
      return detail;
    });
    expect(new Set(details).size).toBe(LANGS.length);
  });

  it('fills in values in the chosen language', () => {
    const finding = { code: 'link-shortener', severity: 'note', params: { host: 'bit.ly' } } as const;
    setLang('en');
    expect(findingText(finding).detail).toContain('uses the URL shortener bit.ly');
    setLang('de');
    expect(findingText(finding).detail).toContain('Kurzlink-Dienst bit.ly');
    expect(getLang()).toBe('de');
  });

  it('leaves no value open for any finding of the spoofed test email', () => {
    const raw = readFileSync(new URL('./fixtures/spoofed.eml', import.meta.url), 'latin1').split(/\r?\n\r?\n/)[0];
    for (const lang of LANGS) {
      setLang(lang);
      for (const finding of buildReport(raw).findings) {
        expect(findingText(finding).detail).not.toContain('undefined');
      }
    }
  });
});

describe('texts', () => {
  it('uses the slogan of the chosen language', () => {
    expect(t().static.slogan).toBe("Spammers' beloved foe");
    setLang('de');
    expect(t().static.slogan).toBe('Der Lieblingsfeind der Spammer');
  });

  it('never translates the name', () => {
    for (const lang of LANGS) {
      setLang(lang);
      expect(t().static.brand, lang).toBe('SMT Watcher');
      expect(t().static.kicker, lang).toBe('Simple Mail Transfer Watcher');
    }
  });

  it('writes every guide title as "program, kind", so that the guide can group by program', () => {
    expect(guideTitlePart('Gmail, headers', 'program')).toBe('Gmail');
    expect(guideTitlePart('Gmail, headers', 'kind')).toBe('headers');
    for (const lang of LANGS) {
      setLang(lang);
      const titles = Object.entries(t().static).filter(([key]) => /^guide.+Title$/.test(key));
      expect(titles.length).toBe(13);
      for (const [key, title] of titles) expect(title, `${lang} ${key}`).toMatch(/^[^,]+.*, [^,]+$/);
    }
  });

  it('names every country and report language in every language', () => {
    for (const lang of LANGS) {
      setLang(lang);
      for (const { code } of COUNTRIES) expect(t().country[code]).toBeTruthy();
      // Brazil has its own report language, though the page has no Brazilian version.
      expect(Object.keys(t().reportLanguages).sort()).toEqual([...LANGS, 'pt-BR', 'ja', 'ko'].sort());
      expect(t().static.translationLink).toBeTruthy();
    }
  });

  it('never calls the lowest level an all-clear', () => {
    expect(t().assessment['no-signs'].detail).toContain('not an all-clear');
    setLang('de');
    expect(t().assessment['no-signs'].detail).toContain('keine Entwarnung');
    expect(t().scale.low).toBe('Unauffällig');
    expect(assess([]).level).toBe('no-signs');
  });
});
