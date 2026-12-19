## Release rules for Codex and Claude

- Batch work and run focused tests locally first. Keep required checks. Avoid duplicate CI and skip builds and releases for documentation-only changes. Build Android APKs manually only when requested.
- Deploy only with owner approval, once per project per Europe/Berlin calendar day at most, when the day's changes are ready. No scheduled uploads, empty trigger commits or deployment markers.
- Check today's completed and running deployments across sessions, Actions and local tools first. Use one channel. Defer later changes unless an additional release is necessary. Record the reason without secrets.
- Verify the result and report the deployed revision, checks and any pending changes. Leave billing limits unchanged.

Use Actions → Run workflow manually. Deploy from the private dev branch only. Start in check mode if the server status is unknown. Use deploy for the site only. See docs/mobile-deploy.md. Never publish from a cloud session. The workflow checks successful production runs. For a necessary extra deployment enter the reason in urgent_reason. Start a fresh run for retries.

Also follow the project instructions in CLAUDE.md.
