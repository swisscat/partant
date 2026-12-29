# Status

Last updated: 2026-12-29

## Done

- Prototype, spec, logo.
- In Cloudflare: D1 database and backup bucket, both restricted to the EU and managed by OpenTofu. The first apply, on
  2026-12-29, could not create the KV namespace `partant-oauth`: the token lacked **Workers KV Storage: Edit**. Once
  it has it, run **Infrastructure** again with `apply`. Only connecting Claude needs it.
- Worker that refuses everything except `/api/health`, and a waiting page that can be installed on a phone.
- Merging to `main` applies database migrations, publishes the Worker and checks the live address.
- Backups: every night, an encrypted copy goes to `partant-backups`, then is restored into an empty database and
  compared. GitHub emails the owner if it fails.

## Next

1. Passkey login and the group link.
2. Orders, then products, then installation help, then Claude.

The app's address is `https://partant.swisscat.workers.dev`.
