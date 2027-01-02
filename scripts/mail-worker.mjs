import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';
import { decodeMailImage } from '../test/decodeMailImage.ts';

const { readBase, assessBase, readCandidate, assessCandidate, campaignSignal, MAX_BATCH, readSelection, loadMessage } =
  await import(pathToFileURL(workerData.core));
const hash = data => createHash('sha256').update(data).digest('hex');
// Equality is sufficient for comparison. No message text or contacts leave this worker.
function privateSignal(report) {
  const signal = campaignSignal(report);
  if (!signal) return;
  return {
    match: signal.match, key: hash(signal.key), identity: hash(signal.identity), preview: '',
    phrases: new Set([...signal.phrases].map(hash)),
  };
}
function result(report, assess) {
  const { level, phishingSigns, pattern } = assess(report.findings);
  const findings = report.findings.map(f => f.severity + '/' + f.code).sort();
  return { level, phishingSigns, findings, pattern: pattern?.kind };
}

const rows = [];
const decode = workerData.qr ? decodeMailImage : undefined;
async function compare({ name, path, index }, entry) {
  try {
    if (entry && !entry.report) throw new Error('Selection read failed');
    const bytes = entry ? new Uint8Array(entry.source.data) : readFileSync(path);
    const filename = 'mail' + extname(path);
    const base = await readBase(filename, Uint8Array.from(bytes).buffer, decode);
    const candidate = entry?.report ?? await readCandidate(filename, Uint8Array.from(bytes).buffer, decode);
    const id = base.messageId?.trim();
    rows.push({
      name, index, digest: hash(bytes), id: id ? hash(id) : null,
      ...(workerData.campaigns && { signal: privateSignal(candidate) }),
      before: result(base, assessBase), after: result(candidate, assessCandidate),
      ...(candidate.qr && { qr: { checked: candidate.qr.checked, skipped: candidate.qr.skipped,
        ...candidate.qr.skips, codes: candidate.qr.codes, hosts: candidate.qr.hosts.length } }),
    });
  } catch {
    rows.push({ name, index, error: true });
  }
}
const files = workerData.files;
if (workerData.thunderbird) {
  // Thunderbird supplies RFC822 files. Keep MSG and saved text in their original
  // formats for the parser comparison instead of changing them by conversion.
  const api = { messages: { getRaw: async id => new File([readFileSync(files[id - 1].path)], 'message.eml') } };
  const load = (id, fileName) => {
    const path = files[id - 1].path;
    if (/\.eml$/i.test(path)) return loadMessage(api, id, fileName);
    return { fileName: 'mail' + extname(path), data: Uint8Array.from(readFileSync(path)).buffer };
  };
  for (let start = 0; start < files.length; start += MAX_BATCH) {
    const ids = files.slice(start, start + MAX_BATCH).map((_, i) => start + i + 1);
    let index = start;
    for await (const entry of readSelection(ids, load, undefined, decode)) await compare(files[index++], entry);
  }
} else {
  for (const file of files) await compare(file);
}
parentPort.postMessage(rows);
