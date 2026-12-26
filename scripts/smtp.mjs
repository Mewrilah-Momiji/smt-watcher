// The contact form's mail login from .env.local: SMTP_USER, SMTP_PASSWORD and optionally SMTP_HOST. Without the first two,
// the form uses PHP's mail(). public/private/smtp.php sends, this file only reads and tests the login.
import { connect } from 'node:tls';

/** Null without a login. By default the mail server is the FTP server, as at All-Inkl, where SSH has its own name. */
export function smtpSettings(env, deployConfig) {
  const { SMTP_USER: user, SMTP_PASSWORD: password } = env;
  if (!user && !password) return null;
  if (!user || !password) throw new Error('SMTP_USER and SMTP_PASSWORD belong together, one of them is missing.');
  const host = env.SMTP_HOST || (deployConfig.FTP_HOST || deployConfig.SSH_HOST || '').replace(/^ssh-/, '');
  if (!/^[a-z0-9.-]+$/i.test(host)) throw new Error('SMTP_HOST is not a host name.');
  return { host, user, password };
}

/** Signs in and leaves without sending anything. Errors name the step, never the password. */
export async function checkSmtpLogin({ host, user, password, port = 465 }, options = {}) {
  const socket = connect({ host, port, servername: host, ...options });
  socket.setEncoding('utf8');
  socket.setTimeout(15_000, () => socket.destroy(new Error('no answer in time')));
  try {
    const lines = (async function* () {
      let rest = '';
      for await (const chunk of socket) {
        const parts = (rest + chunk).split('\r\n');
        rest = parts.pop();
        yield* parts;
      }
    })();
    const say = async (command, expected, step) => {
      if (command) socket.write(`${command}\r\n`);
      for (;;) {
        const { value: line, done } = await lines.next();
        if (done) throw new Error(`connection closed at ${step}`);
        if (line[3] === '-') continue;
        if (!line.startsWith(expected)) throw new Error(`${step} refused with ${line.slice(0, 3)}`);
        return;
      }
    };
    await say('', '220', 'connection');
    await say('EHLO localhost', '250', 'EHLO');
    await say(`AUTH PLAIN ${Buffer.from(`\0${user}\0${password}`).toString('base64')}`, '235', 'login');
    socket.write('QUIT\r\n');
  } catch (error) {
    throw new Error(`Mail server ${host}: ${error.message}`);
  } finally {
    socket.destroy();
  }
}
