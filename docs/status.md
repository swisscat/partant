# Status

Last updated: 2026-12-31

## Done

- Prototype, spec, logo.
- In Cloudflare: D1 database, KV namespace for Claude's connections (`99cb02ebaecb4d2cb2e4d38226384627`)
  and backup bucket, all restricted to the EU and managed by OpenTofu since 2026-12-29.
- Worker that refuses everything except `/api/health`, and a waiting page that can be installed on a phone.
- Merging to `main` applies database migrations, publishes the Worker and checks the live address.
- Backups: every night, an encrypted copy goes to `partant-backups`, then is restored into an empty database and
  compared. GitHub emails the owner if it fails.

- The group link is enough: a first name to join, or one's name in the list to come back, for 180 days. Admins log in
  with a personal link instead. No passkeys since 2026-12-31: see [the decision](decisions/0003-group-link.md). Names are
  unique whatever the accents and capitals.
- Admins see the group link, replace it, create a personal link for an admin, and remove people.
  Removing really deletes the account and replaces the group link. Neither an admin nor their access can be removed there.

- Installable, with help for each phone on the home page. It opens at once from a saved copy (`apps/web/public/sw.js`),
  offers a new version when it finds one (`updates.ts`), and pulling down reloads everything. Same as Family planner.

- Orders from start to finish, free baskets and shared boxes, ideas, and shops with their own products and pictures.
  Changes made at the same moment do not overwrite each other: see `orders.version`.
- Claude, at `https://partant.swisscat.workers.dev/mcp`: the address and what it may do are in the app's settings.

- poivre.ch: 1206 products with prices and pictures, imported by Claude on 2026-12-30. Importing again updates them.
- Each place has a page with its products and settings.
- Admins see a warning on the home page when no backup has worked for two days: GitHub stops scheduled workflows of
  public repositories after 60 days without activity, without calling it a failure.
- `orders.twint` (0004), `passkeys` and `auth_challenges` are no longer used: a later migration can remove them.
- Public repository, under the MIT licence.

## First admin, or no admin can log in

1. On the phone, open `https://partant.swisscat.workers.dev/acces`, tap **Préparer un lien**, and copy the code. Keep the
   page open.
2. In GitHub, **Actions > Invite > Run workflow**: enter the first name and paste the code. A new name creates an admin.
   An existing one, written exactly as in the app, logs in again and stays as it is.
3. When it has finished, go back to the page and tap **Ouvrir mon lien**, or paste the link in the installed app. It works once, for 24 hours.

## To check

- On a real iPhone and a real Android phone: installing, a new version, joining, logging in again, and the link opened from WhatsApp.
- Pictures of the shop on a real phone.
- CPU time of Claude's calls in production, against the 10 ms limit of the free plan.

## Next

1. Notifications.
2. Leaving the group by oneself, and what happens to someone's orders when they leave.

The app's address is `https://partant.swisscat.workers.dev`.
