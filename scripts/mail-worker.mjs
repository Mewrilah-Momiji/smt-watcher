import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';
import { decodeMailImage } from '../test/decodeMailImage.ts';

const { readBase, assessBase, readCandidate, assessCandidate } = await import(pathToFileURL(workerData.core));
const hash = data => createHash('sha256').update(data).digest('hex');
function result(report, assess) {
  const { level, phishingSigns, pattern } = assess(report.findings);
  const findings = report.findings.map(f => f.severity + '/' + f.code).sort();
  return { level, phishingSigns, findings, pattern: pattern?.kind };
}

const rows = [];
for (const { name, path } of workerData.files) {
  try {
    const bytes = readFileSync(path);
    const filename = 'mail' + extname(path);
    const decode = workerData.qr ? decodeMailImage : undefined;
    const base = await readBase(filename, Uint8Array.from(bytes).buffer, decode);
    const candidate = await readCandidate(filename, Uint8Array.from(bytes).buffer, decode);
    const id = base.messageId?.trim();
    rows.push({
      name, digest: hash(bytes), id: id ? hash(id) : null,
      before: result(base, assessBase), after: result(candidate, assessCandidate),
      ...(candidate.qr && { qr: { checked: candidate.qr.checked, skipped: candidate.qr.skipped,
        ...candidate.qr.skips, codes: candidate.qr.codes, hosts: candidate.qr.hosts.length } }),
    });
  } catch {
    rows.push({ name, error: true });
  }
}
parentPort.postMessage(rows);
