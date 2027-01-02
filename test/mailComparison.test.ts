import { describe, expect, it } from 'vitest';
import { readGroups, summarize } from './mailComparison';

const clear = { level: 'no-signs', phishingSigns: false, findings: [] } as const;
const warning = { level: 'some-signs' as const, phishingSigns: false, findings: ['warning/example'] };
const pair = { digest: '00aa', id: 'private-id', before: clear, after: clear };

describe('local mail comparison', () => {
  it('counts new or changed labels on legitimate mail even if the warning level stays the same', () => {
    const tagged = { ...warning, pattern: 'advance' as const };
    const rows = [
      { ...pair, before: warning, after: tagged },
      { ...pair, before: tagged, after: { ...warning, pattern: 'account' as const } },
      { ...pair, before: tagged, after: warning },
    ];
    expect(summarize(rows, true)).toMatchObject({
      patternAdded: 1, patternChanged: 1, patternRemoved: 1, patterns: { advance: 1, account: 1 },
      regressions: 2, stronger: 0, weaker: 0, findingsChanged: 0, newWarnings: 0,
    });
    expect(summarize(rows, false).regressions).toBe(0);
  });

  it('catches offsetting changes in either direction', () => {
    const rows = [{ ...pair, before: warning }, { ...pair, digest: 'ffbb', after: warning }];
    for (const legitimate of [true, false]) {
      const report = summarize(rows, legitimate);
      expect(report.before).toEqual(report.after);
      expect(report).toMatchObject({ regressions: 1, stronger: 1, weaker: 1, findingsChanged: 2 });
    }
  });

  it('tracks a phishing flag even when the level stays the same', () => {
    const phishing = { ...warning, phishingSigns: true };
    expect(summarize([{ ...pair, before: warning, after: phishing }], true)).toMatchObject({ regressions: 1, phishingAdded: 1 });
    expect(summarize([{ ...pair, before: phishing, after: warning }], false)).toMatchObject({ regressions: 1, phishingRemoved: 1 });
  });

  it('flags new warnings on legitimate mail even without a level change', () => {
    const note = { ...clear, findings: ['note/example'] };
    const added = { ...clear, findings: ['warning/example'] };
    expect(summarize([{ ...pair, after: note }], true)).toMatchObject({ regressions: 0, findingsChanged: 1 });
    expect(summarize([{ ...pair, before: note, after: added }], true)).toMatchObject({ regressions: 1, newWarnings: 1 });
  });

  it('keeps every mixed group out of the holdout regardless of order', () => {
    const rows = [pair, { ...pair, digest: '03aa' }, { ...pair, digest: '0aaa', id: 'other', after: warning }];
    const report = summarize(rows, false);
    expect(report).toEqual(summarize(rows.reverse(), false));
    expect(report).toMatchObject({
      files: 3, historicalHeld: 2, overlap: 1, heldFiles: 1, groups: 2, heldGroups: 1,
      repeatedIds: 1, exactDuplicates: 0, heldBefore: { 'no-signs': 1 }, heldAfter: { 'some-signs': 1 },
    });
  });

  it('uses the file digest for missing IDs and excludes errors from assessment counts', () => {
    const row = { ...pair, id: null };
    const report = summarize([row, row, { ...row, digest: 'ffbb' }, { error: true }], true);
    expect(report).toMatchObject({
      files: 4, errors: 1, groups: 2, missingIds: 3, exactDuplicates: 1, repeatedIds: 0,
      historicalHeld: 2, overlap: 0, heldFiles: 2, heldGroups: 1, after: { 'no-signs': 3 },
    });
  });

  it('excludes a held file if its ID was read in another collection', () => {
    const read = readGroups([pair, { ...pair, digest: 'ffbb' }]);
    expect(summarize([pair], false, read)).toMatchObject({ historicalHeld: 1, overlap: 1, heldFiles: 0, heldGroups: 0 });
  });

  it('returns counts without message identifiers, file digests or findings', () => {
    const output = JSON.stringify(summarize([{ ...pair, after: warning }], false));
    expect(output).not.toMatch(/private-id|00aa|example/);
  });
});
