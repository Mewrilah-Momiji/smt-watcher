import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';

const { readBase, assessBase, readCandidate, assessCandidate } = await import(pathToFileURL(workerData.core));
const hash = data => createHash('sha256').update(data).digest('hex');
function result(report, assess) {
  const { level, phishingSigns } = assess(report.findings);
  const findings = report.findings.map(f => f.severity + '/' + f.code).sort();
  return { level, phishingSigns, findings };
}

const rows = [];
for (const { name, path } of workerData.files) {
  try {
    const bytes = readFileSync(path);
    const filename = 'mail' + extname(path);
    const base = await readBase(filename, Uint8Array.from(bytes).buffer);
    const candidate = await readCandidate(filename, Uint8Array.from(bytes).buffer);
    const id = base.messageId?.trim();
    rows.push({
      name, digest: hash(bytes), id: id ? hash(id) : null,
      before: result(base, assessBase), after: result(candidate, assessCandidate),
    });
  } catch {
    rows.push({ name, error: true });
  }
}
parentPort.postMessage(rows);
