// Manual release from private dev. Do not rebuild or upload the site.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { connect, missingSettings } from './remote.mjs';
import { buildExtension, compareVersions, fingerprint, manifestInfo, packageDir, packageExtension, released, thunderbirdVersion } from './thunderbird-lib.mjs';

const check = process.argv.includes('--check');
const expected = process.env.TESTED_FINGERPRINT;
if (!/^[a-f0-9]{64}$/.test(expected ?? '')) throw new Error('Provide the locally tested build fingerprint.');
const previous = released();
const version = thunderbirdVersion();
if (!previous || compareVersions(version, previous.version) <= 0) throw new Error('Raise thunderbirdVersion first.');

const base = 'https://smtwatcher.com/thunderbird/';
const response = await fetch(base + 'updates.json', { redirect: 'error', cache: 'no-store' });
if (!response.ok) throw new Error('Cannot verify current update feed.');
const feed = await response.json();
const ids = Object.keys(feed.addons);
if (ids.length !== 1 || feed.addons[ids[0]].updates.at(-1)?.version !== previous.version) {
  throw new Error('Live version does not match the recorded release.');
}
process.env.VITE_ADDON_ID = ids[0];
buildExtension();
const manifest = manifestInfo();
if (manifest.version !== version || manifest.updateUrl !== base + 'updates.json' || manifest.id !== ids[0]
  || fingerprint() !== expected || expected === previous.fingerprint) throw new Error('Build differs from tested extension or is unchanged.');
console.log('Verified tested Thunderbird build', version, expected);
if (check) process.exit(0);

if (process.env.GITHUB_REF !== 'refs/heads/dev' || process.env.MODE !== 'thunderbird') throw new Error('Use the manual Thunderbird workflow on dev.');
const config = parseEnv(readFileSync('.deploy.env', 'utf8'));
if (!config.SSH_HOST || missingSettings(config).length) throw new Error('Missing SSH deploy settings.');
packageExtension();
const remote = await connect(config);
try {
  const current = await remote.readFile('thunderbird/updates.json');
  if (!current || JSON.stringify(JSON.parse(current)) !== JSON.stringify(feed)) throw new Error('Remote feed changed.');
  // Keep the old update available until both new downloads have been verified.
  for (const file of [`smt-watcher-${version}.xpi`, 'smt-watcher.xpi', 'updates.json']) {
    const bytes = readFileSync(join(packageDir, file));
    await remote.replaceFile('thunderbird/' + file, bytes);
    const live = await fetch(base + file, { redirect: 'error', cache: 'no-store' });
    if (!live.ok || !bytes.equals(Buffer.from(await live.arrayBuffer()))) throw new Error('Verification failed for ' + file);
    console.log('Verified', file);
  }
  await remote.remove(`thunderbird/smt-watcher-${previous.version}.xpi`);
} finally {
  remote.close();
}
