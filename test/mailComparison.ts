import type { Assessment } from '../src/core/assessment';

type Result = Pick<Assessment, 'level' | 'phishingSigns'> & { findings: readonly string[] };
type Pair = { digest: string; id: string | null; before: Result; after: Result };
type Row = { error: true } | Pair;
const rank = { 'no-signs': 0, 'some-signs': 1, 'many-signs': 2 };

function counts() {
  return { 'no-signs': 0, 'some-signs': 0, 'many-signs': 0, phishing: 0 };
}

function add(target: ReturnType<typeof counts>, result: Result) {
  target[result.level]++;
  if (result.phishingSigns) target.phishing++;
}

function groupKey({ id, digest }: Pair) {
  return id ? 'id/' + id : 'file/' + digest;
}

// Match the historical split in realMailChecks, including the first-byte modulo.
function historicallyHeld(digest: string) {
  return parseInt(digest.slice(0, 2), 16) % 10 < 3;
}

export function readGroups(rows: Row[]) {
  const keys = new Set<string>();
  for (const row of rows) {
    if (!('error' in row) && !historicallyHeld(row.digest)) keys.add(groupKey(row));
  }
  return keys;
}

export function summarize(rows: Row[], legitimate: boolean, read = readGroups(rows)) {
  const report = {
    files: rows.length, errors: 0, regressions: 0, before: counts(), after: counts(),
    stronger: 0, weaker: 0, phishingAdded: 0, phishingRemoved: 0, findingsChanged: 0, newWarnings: 0,
    exactDuplicates: 0, missingIds: 0, repeatedIds: 0, groups: 0,
    historicalHeld: 0, overlap: 0, heldFiles: 0, heldGroups: 0,
    heldBefore: counts(), heldAfter: counts(),
  };
  const seen = new Set<string>();
  const groups = new Map<string, number>();
  for (const row of rows) {
    if ('error' in row) {
      report.errors++;
      continue;
    }
    const { digest, id } = row;
    if (seen.has(digest)) report.exactDuplicates++;
    seen.add(digest);
    if (!id) report.missingIds++;
    const key = groupKey(row);
    const previous = groups.get(key) ?? 0;
    if (id && previous === 1) report.repeatedIds++;
    groups.set(key, previous + 1);
    if (historicallyHeld(digest)) report.historicalHeld++;
    const { before, after } = row;
    add(report.before, before);
    add(report.after, after);
    if (!read.has(key)) {
      if (!previous) report.heldGroups++;
      report.heldFiles++;
      add(report.heldBefore, before);
      add(report.heldAfter, after);
    }
    const delta = rank[after.level] - rank[before.level];
    const flag = Number(after.phishingSigns) - Number(before.phishingSigns);
    if (delta > 0) report.stronger++;
    if (delta < 0) report.weaker++;
    if (flag > 0) report.phishingAdded++;
    if (flag < 0) report.phishingRemoved++;
    if (before.findings.join(',') !== after.findings.join(',')) report.findingsChanged++;
    const newWarning = after.findings.some(code => code.startsWith('warning/') && !before.findings.includes(code));
    if (newWarning) report.newWarnings++;
    if (legitimate ? delta > 0 || flag > 0 || newWarning : delta < 0 || flag < 0) report.regressions++;
  }
  report.groups = groups.size;
  report.overlap = report.historicalHeld - report.heldFiles;
  return report;
}
