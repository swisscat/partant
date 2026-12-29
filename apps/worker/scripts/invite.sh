#!/usr/bin/env bash
# Activates a personal link for 24 hours. Called by .github/workflows/invite.yml.
# INVITE_NAME: the person's first name. INVITE_CODE: the code shown on /acces, which is only the
# SHA-256 of the link's secret, so it can safely appear in logs. Extra arguments go to cf (--local).
set -euo pipefail
export LC_ALL=C.UTF-8 # So that [:alpha:] accepts accents.

if ! [[ "$INVITE_NAME" =~ ^[[:alpha:]][[:alpha:]\ \'-]{0,39}$ ]]; then
	echo "The name must be 1 to 40 letters, spaces, hyphens or apostrophes." >&2
	exit 1
fi
if ! [[ "$INVITE_CODE" =~ ^[0-9a-f]{64}$ ]]; then
	echo "The code must be the 64 characters shown on the page, not the link." >&2
	exit 1
fi

# A new link replaces unused ones for the same person. For an existing account it only adds a passkey: whether
# that account is an admin does not change. A new name creates an admin.
body=$(jq -n --arg name "$INVITE_NAME" --arg code "$INVITE_CODE" --arg id "$(cat /proc/sys/kernel/random/uuid)" '{
	batch: [
		{ sql: "DELETE FROM invitations WHERE display_name = ? COLLATE NOCASE", params: [$name] },
		{
			sql: "INSERT INTO invitations (token_hash, user_id, display_name, is_admin, expires_at) VALUES (?1, coalesce((SELECT id FROM users WHERE display_name = ?2 COLLATE NOCASE), ?3), ?2, 1, (unixepoch() + 86400) * 1000)",
			params: [$code, $name, $id]
		}
	]
}')
cf d1 raw c2fe9b0c-14a0-4d32-8456-ea6257174d64 --body "$body" "$@"
