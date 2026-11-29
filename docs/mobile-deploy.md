# Emergency deploy from a phone

The workflow `.github/workflows/deploy.yml` builds and uploads the site from the private repository `smt_watcher_beta`. It works in a phone browser.

## Once, on the PC

Load the deploy key with `ssh-add`, then run `scripts/setup-mobile-deploy.ps1`. The script says what it changes. Afterwards the check run must be green.

## On the phone

1. Open https://github.com/Mewrilah-Momiji/smt_watcher_beta/actions/workflows/deploy.yml and sign in.
2. Tap "Run workflow". Leave "Use workflow from" at `dev`.
3. `ref`: what to put online. `dev` for the newest state, a tag such as `v0.5.71` to roll back.
4. `mode`: `deploy` to upload, `check` to only build and test the connection.
5. A green run means the site is online and `private/` is closed. On a red run, open it and read the failed step.

To change code from the phone first, start a Claude Code session on the repository `smt_watcher_beta`, have it commit to `dev`, then run the workflow.

## What it does not do

- It does not release the Thunderbird extension. The server keeps the one it has.
- It does not set a version or a tag and does not push to the public repository. Do that on the PC afterwards.
- A tag from before 0.5.68 has no SSH deploy and cannot be used. Going back below 0.5.71 is untested, as the database changed there.

## Withdraw the access

Remove the line ending in `smtw-github-deploy` from `~/.ssh/authorized_keys` on the server, and delete the secrets in the repository settings.
