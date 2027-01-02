import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';
import { decodeMailImage } from '../test/decodeMailImage.ts';

const { readBase, assessBase, readCandidate, assessCandidate, campaignSignal } = await import(pathToFileURL(workerData.core));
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
for (const { name, path, index } of workerData.files) {
  try {
    const bytes = readFileSync(path);
    const filename = 'mail' + extname(path);
    const decode = workerData.qr ? decodeMailImage : undefined;
    const base = await readBase(filename, Uint8Array.from(bytes).buffer, decode);
    const candidate = await readCandidate(filename, Uint8Array.from(bytes).buffer, decode);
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
parentPort.postMessage(rows);
