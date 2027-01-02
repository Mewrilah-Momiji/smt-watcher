import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { readGroups, summarize } from '../test/mailComparison.ts';

const root = resolve(import.meta.dirname, '..');
const { values } = parseArgs({ options: {
  base: { type: 'string', default: 'HEAD' },
  collections: { type: 'string' },
  qr: { type: 'boolean' },
  campaigns: { type: 'boolean' },
  thunderbird: { type: 'boolean' },
  'extra-legitimate': { type: 'string', multiple: true },
  'extra-abuse': { type: 'string', multiple: true },
} });
const sets = [
  ['LegitimeMails', true, join(root, 'LegitimeMails')],
  ['SpamMails', false, join(root, 'SpamMails')],
];
if (values.collections !== undefined) {
  const external = [
    'apache-2026-10', 'princeton', 'nazario-2023', 'nazario-2024', 'nazario-2025',
    'phishing-pot', 'phishing-pot-2026-11', 'phishing-pot-2026-12',
    'untroubled-2026-09', 'untroubled-2026-10', 'untroubled-2026-11',
  ];
  for (const name of external) {
    sets.push([name, name.startsWith('apache-') || name === 'princeton', resolve(values.collections, name, 'mails')]);
  }
}
// Keep optional local archives separate from the standard collections and their totals.
for (const kind of ['extra-legitimate', 'extra-abuse']) {
  for (const [index, folder] of (values[kind] ?? []).entries()) {
    if (!folder.trim()) throw new Error('Empty archive path');
    sets.push([kind + '-' + (index + 1), kind === 'extra-legitimate', resolve(folder)]);
  }
}

// Both local analysis cores use the same installed dependencies.
async function bundle(dir, revision) {
  execFileSync('git', ['archive', '--output=' + join(dir, 'base.tar'), '--format=tar', revision, 'src/core', 'src/data'], { cwd: root });
  execFileSync('tar', ['-xf', 'base.tar'], { cwd: dir });
  const entry = join(dir, 'index.ts');
  writeFileSync(entry, `
    export { readMail as readBase } from './src/core/readMail';
    export { assess as assessBase } from './src/core/assessment';
    export { readMail as readCandidate } from '../src/core/readMail';
    export { assess as assessCandidate } from '../src/core/assessment';
    export { campaignSignal, findCampaigns } from '../src/core/campaigns';
    export { MAX_BATCH } from '../src/core/batch';
    export { readSelection, loadMessage } from '../extensions/thunderbird/selection';
  `);
  const { build } = await import('vite');
  await build({
    root, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
    build: { ssr: entry, outDir: join(dir, 'out'), rolldownOptions: { output: { entryFileNames: 'core.mjs' } } },
  });
  return join(dir, 'out', 'core.mjs');
}

function runWorker(core, files) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./mail-worker.mjs', import.meta.url), {
      workerData: { core, files, qr: values.qr, campaigns: values.campaigns, thunderbird: values.thunderbird }, stdout: true, stderr: true,
    });
    // A parser may log details of a damaged message. Never forward worker output.
    worker.stdout.resume();
    worker.stderr.resume();
    let rows;
    worker.on('message', data => { rows = data; });
    worker.on('error', () => reject(new Error('Worker failed')));
    worker.on('exit', code => code === 0 && rows?.length === files.length ? resolve(rows) : reject(new Error('Incomplete batch')));
  });
}

async function main() {
  const revision = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', values.base + '^{commit}'],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const files = [];
  for (const [name, , folder] of sets) {
    const entries = readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter(file => file.isFile() && /\.(eml|msg|txt)$/i.test(file.name));
    if (!entries.length) throw new Error('Empty collection');
    for (const file of entries) files.push({ name, path: join(file.parentPath, file.name), index: files.length });
  }
  const dir = mkdtempSync(join(root, '.mail-comparison-'));
  try {
    const core = await bundle(dir, revision);
    const { MAX_BATCH, findCampaigns } = await import(pathToFileURL(core));
    console.log(JSON.stringify({ revision, candidate: 'working tree', files: files.length, sets: sets.length,
      ...(values.thunderbird && { thunderbirdBatches: Math.ceil(files.length / MAX_BATCH) }) }));
    const count = Math.min(8, availableParallelism(), files.length);
    const span = values.thunderbird ? MAX_BATCH : 1;
    const batches = Array.from({ length: count }, (_, i) => files.filter((_, n) => Math.floor(n / span) % count === i));
    const rows = (await Promise.all(batches.map(batch => runWorker(core, batch)))).flat();
    if (values.campaigns) {
      const legitimate = new Set(sets.filter(([, legit]) => legit).map(([name]) => name));
      const isLegit = row => legitimate.has(row.name);
      rows.sort((a, b) => a.index - b.index);
      function check(selected, batchSize = selected.length || 1) {
        const stats = { files: selected.length, groups: 0, grouped: 0, legitimate: 0, mixed: 0, byMatch: {} };
        for (let i = 0; i < selected.length; i += batchSize) {
          const batch = selected.slice(i, i + batchSize);
          for (const { members, match } of findCampaigns(batch.map(row => row.signal))) {
            const count = members.filter(index => isLegit(batch[index])).length;
            stats.groups++;
            stats.grouped += members.length;
            stats.legitimate += count;
            if (count && count < members.length) stats.mixed++;
            stats.byMatch[match] = (stats.byMatch[match] ?? 0) + 1;
          }
        }
        if (stats.legitimate) process.exitCode = 1;
        return stats;
      }
      const standard = rows.filter(row => !row.name.startsWith('extra-'));
      console.log(JSON.stringify({ campaigns: {
        standard: check(standard), all: check(rows), legitimateOnly: check(rows.filter(isLegit)), batches: check(rows, MAX_BATCH),
      } }));
    }
    const read = readGroups(rows);
    for (const [name, legitimate] of sets) {
      const selected = rows.filter(row => row.name === name);
      const report = summarize(selected, legitimate, read);
      if (values.qr) {
        const qr = { mails: 0, checked: 0, skipped: 0, codes: 0, hosts: 0, small: 0, limit: 0, invalid: 0 };
        for (const row of selected) {
          if (!row.qr) continue;
          qr.mails++;
          for (const key of Object.keys(row.qr)) qr[key] += row.qr[key];
        }
        report.qr = qr;
      }
      console.log(JSON.stringify({ name, legitimate, ...report }));
      if (report.errors || report.regressions) process.exitCode = 1;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch(() => {
  console.error('Comparison incomplete. Check the trusted Git revision, Git, tar, dependencies and selected mail folders.');
  process.exitCode = 2;
});
