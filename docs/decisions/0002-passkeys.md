# 2. Log in with a passkey

Date: 2026-12-29. Status: replaced by [3](0003-group-link.md).

**Decision.** A neighbour opens the group link, gives a first name and confirms with Face ID or a fingerprint.

**Why.** A name alone would tie the account to one browser. The installed app and the page that connects
Claude can each be a separate browser session, so people must be able to log in again easily. Family planner
already has this code.

**Trade-offs.** Passkeys belong to the address `partant.swisscat.workers.dev`: changing it means registering
again. A lost passkey needs a personal link from an admin.
