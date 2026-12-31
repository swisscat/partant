# 3. The group link is enough to log in

Date: 2026-12-31. Status: accepted. Replaces [2](0002-passkeys.md).

**Decision.** No passkeys. Whoever has the group link joins with a first name, or comes back by choosing their name in
the list. Admins are not in that list: they log in with a personal link, which works once.

**Why.** The owner wants joining to be as simple as possible, between neighbours who trust each other. The installed app
on an iPhone does not share Safari's login, so everyone has to log in at least twice: there, the link is pasted.

**Trade-offs.** Anyone with the link can act as any member who is not an admin, and see what they see, TWINT numbers
included. If the link spreads, an admin replaces it, but that does not end sessions already open: the person has to be
removed. Admins are kept apart because they can remove people.
