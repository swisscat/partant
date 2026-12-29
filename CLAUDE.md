# Partant

Group orders between neighbours. Same stack as `swisscat/family-planner`, kept fully separate from it:
own Worker, database, secrets and state.

## How work happens

The owner works from a phone. Never ask them to run a command locally. Anything that needs credentials
runs in GitHub Actions, with secrets they enter on GitHub themselves. Never ask for a secret in chat.

Work on a branch and open a pull request. Start with `docs/status.md`, and update it at the end.

## Layout

- `infra/`: OpenTofu. Owns D1, KV and R2.
- `docs/spec.md`: what the app does. `docs/prototype/`: the clickable prototype, for reference only.
- `brand/`: logo and icons. `logo.svg` has no background and follows the light or dark theme. Phone icons need a filled square, so they are on white.

To come: `apps/worker/` (API and MCP), `apps/web/` (Preact), `packages/core/` (all business logic, shared
by the API and MCP), `packages/db/migrations/`.

## Rules

- Never create, change or delete a Cloudflare resource by hand, through an API or connector, or with `cf`.
  Change `infra/` in a pull request: it shows the plan, and merging it applies it.
- Merging a pull request that touches `infra/` is the owner's approval. Claude merges one, or starts
  `apply`, only when the owner asks for that specific change after seeing its plan.
- Never weaken the check that refuses to delete or replace resources without an explicit request.
- An infrastructure change goes in its own pull request, merged before the code that needs it.
- The Cloudflare account also runs Family planner. Never touch its resources, and keep daily use low: the
  free plan's limits are shared.
- Use `cf`, not Wrangler. Always give bindings an `id`, so a deploy never creates resources.
- Every route is closed unless it is deliberately public.
- This is other people's data: deleting an account or an order really deletes it.
- Money never passes through the app.
- Screens are in French only, for now.
- Free plan limits: 10 ms CPU and 50 D1 queries per request.
- No secrets in Git, logs or OpenTofu state.
