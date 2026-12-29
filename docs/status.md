# Status

Last updated: 2026-12-29

## Done

- Prototype, spec, logo.
- In Cloudflare: D1 database, KV namespace for Claude's connections (`99cb02ebaecb4d2cb2e4d38226384627`, not used yet)
  and backup bucket, all restricted to the EU and managed by OpenTofu since 2026-12-29.
- Worker that refuses everything except `/api/health`, and a waiting page that can be installed on a phone.
- Merging to `main` applies database migrations, publishes the Worker and checks the live address.
- Backups: every night, an encrypted copy goes to `partant-backups`, then is restored into an empty database and
  compared. GitHub emails the owner if it fails.

## Next

1. Passkey login and the group link.
2. Orders, then products, then installation help, then Claude.

The app's address is `https://partant.swisscat.workers.dev`.
