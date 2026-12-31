# 3. The group link is enough to log in

Date: 2026-12-31. Status: accepted. Replaces [2](0002-passkeys.md).

**Decision.** No passkeys. Whoever has the group link joins with a first name, or comes back by choosing their name in
the list, admins included. A personal link, from the Invite workflow, only creates the first admin or helps when nobody
has the group link.

**Why.** The owner wants joining to be as simple as possible, between neighbours who trust each other. The installed app
on an iPhone does not share Safari's login, so everyone has to log in at least twice: there, the link is pasted.

**Trade-offs.** Anyone with the link can act as any member, and see what they see, TWINT numbers included. As an admin,
they can also remove people and replace the link. Admins were kept apart for a few hours: the owner found it locked them
out, and chose this. If the link spreads, an admin replaces it, but that does not end sessions already open.
