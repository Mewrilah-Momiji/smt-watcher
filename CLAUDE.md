# SMT Watcher

Private repository `smt_watcher_beta`, branch `dev`. Read `docs/roadmap.md` (principles, release steps) before changing anything.

- Answer the owner in German. Code, comments and Git are in English.
- Versions only go up by 0.0.1. Never push to the public repository from a cloud session.
- The private mail sets are not in the repository, so a new or changed rule cannot be measured here. Say so and keep such changes for the PC unless the owner wants an urgent fix.
- The deploy does not release the Thunderbird extension.
- Roll back by reverting the commit and deploying that.

## Deploying from a phone or cloud session

There is no SSH key and no access data here. GitHub Actions uploads (`.github/workflows/deploy.yml`), started by the commit message of a push to `dev` or to a `claude/...` branch:

- `[check]` in the message: builds and tests the connection, uploads nothing.
- `[deploy]` in the message: tests, builds, uploads the site and checks that private/ stays closed.

Only use `[deploy]` when the owner asks for it in this session. Never write either marker into a commit message otherwise, not even to quote it. Run `[check]` first if the last run is unknown. An empty commit (`git commit --allow-empty`) is enough to redeploy.

After pushing, look at the run under Actions and report its result. If you cannot read it, say so and give the owner the link. Prefer committing to `dev`; if you can only push your own `claude/...` branch, say that it is not merged yet, because a later deploy from `dev` would undo it.
