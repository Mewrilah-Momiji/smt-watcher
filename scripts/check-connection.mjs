// Signs in to the server and looks for the live site, without changing anything there. A wrong folder in the settings would
// otherwise put a second copy of the site beside the live one, or private/ into the web root.
import { posix } from 'node:path';
import { connect, describe, missingSettings, readEnv } from './remote.mjs';

const config = readEnv(new URL('../.deploy.env', import.meta.url));
const missing = missingSettings(config);
if (missing.length > 0) {
  console.error(`.deploy.env lacks: ${missing.join(', ')}`);
  process.exit(1);
}
let remote;
try {
  console.log(`Connecting over ${describe(config)}`);
  remote = await connect(config, { create: false });
  const holds = async (folder, name) => (await remote.list(folder)).some((file) => file.isFile && file.name === name);
  const privateDir = config.PRIVATE_DIR ? posix.normalize(`${config.PRIVATE_DIR}/`) : 'private/';
  if (!(await holds('.', 'index.html'))) throw new Error('FTP_DIR holds no index.html, so it is not the live site.');
  if (!(await holds(privateDir, 'common.php'))) throw new Error('No common.php where private/ should be. Check PRIVATE_DIR.');
  console.log('Signed in and found the live site and private/. Nothing was changed.');
} catch (error) {
  // Only the message: the access data must not end up in a log.
  console.error(`Connection check failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  remote?.close();
}
