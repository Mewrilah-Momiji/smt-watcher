# Emergency deploy from a phone

The workflow `.github/workflows/deploy.yml` builds and uploads the site from the private repository `smt_watcher_beta`. It works in a phone browser.

## Once

The workflow uploads over encrypted FTP (FTPS) and refuses unencrypted connections. It needs `dev` as the default branch of the private repository and these repository secrets, which the owner sets under Settings > Secrets and variables > Actions:

| Secret | Content |
|---|---|
| `FTP_USER` | Name of the FTP user |
| `FTP_PASSWORD` | Password of that FTP user |
| `DEPLOY_ENV` | `FTP_DIR` and `PRIVATE_DIR` as in `.deploy.env`, and the server as `FTP_HOST` or `SSH_HOST`. Other lines are ignored |
| `SITE_ENV` | `.env.local` |
| `SMTP_USER`, `SMTP_PASSWORD` | Optional: login of the contact form's sender mailbox. Without them, the form uses PHP's `mail()` |

The FTP user must see both folders under the paths in `DEPLOY_ENV`. Before every upload, the workflow signs in and checks that the live site and `private/` are there. If a mail login is set, it signs in there too, without sending a mail.

## On the phone

1. Open https://github.com/Mewrilah-Momiji/smt_watcher_beta/actions/workflows/deploy.yml and sign in.
2. Tap "Run workflow". Leave "Use workflow from" at `dev`.
3. `ref`: what to put online. `dev` for the newest state, a tag such as `v0.5.71` to roll back.
4. `mode`: `deploy` to upload, `check` to only build and test the connection.
5. A green run means the site is online and `private/` is closed. On a red run, open it and read the failed step.

To change code from the phone first, start a Claude Code session on the repository `smt_watcher_beta`, have it commit to `dev`, then run the workflow.

## What it does not do

- The site modes leave Thunderbird unchanged. The separate `thunderbird` mode always builds the dispatched private dev revision and ignores the ref input. It shares the daily production limit.
- For an extension release, build with the production site URL and test the package in Thunderbird. Obtain its fingerprint with `node --input-type=module -e "import {fingerprint} from './scripts/thunderbird-lib.mjs'; console.log(fingerprint())"`. Enter it in `tested_fingerprint`. After a successful release verify the feed and both downloads, then run `node scripts/thunderbird-check.mjs --record` on that same build and commit the release record.
- It does not set a version or a tag and does not push to the public repository. Do that on the PC afterwards.
- A tag from before 0.5.68 cannot be used. Going back below 0.5.71 is untested, as the database changed there.

## Withdraw the access

Change the password of the FTP user or delete the user at the host, and delete the secrets in the repository settings.

One approved release per Berlin day. Only fill in urgent_reason for a necessary extra release.
