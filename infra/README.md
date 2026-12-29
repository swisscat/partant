# Infrastructure

OpenTofu owns every Cloudflare resource except the Worker's code and the state bucket. It runs in GitHub Actions,
so no computer is needed.

## Setup, once

All of this works in a phone's browser. Do not reuse Family planner's values.

1. **State bucket.** Cloudflare > **R2** > **Create bucket**: `partant-tofu-state`, automatic location, no
   jurisdiction.
2. **Its key.** **R2** > **Manage** next to API Tokens > **Create User API token**: **Object Read & Write**, applied
   to `partant-tofu-state` only. Copy the **Access Key ID** and the **Secret Access Key**, shown once. The other
   "Token value" on that page is not used.
3. **Deployment token.** **My Profile** > **API Tokens** > **Create Token** > **Custom token**, with four account
   permissions, all **Edit**: **D1**, **Workers KV Storage**, **Workers R2 Storage**, **Workers Scripts**. Limit it to
   this account.
4. **GitHub.** Repository **Settings** > **Secrets and variables** > **Actions**: add the five secrets.

| Secret | Value |
| --- | --- |
| `R2_STATE_ACCESS_KEY_ID` | Access Key ID from step 2 |
| `R2_STATE_SECRET_ACCESS_KEY` | Secret Access Key from step 2 |
| `CLOUDFLARE_API_TOKEN` | the token from step 3 |
| `TOFU_STATE_PASSPHRASE` | a new random passphrase of 30 characters or more |
| `BACKUP_PASSPHRASE` | another one, for the database backups |

Keep both passphrases in a password manager: GitHub never shows them again, and without them the state and the
backups cannot be read.

## Making a change

1. Change these files in a pull request. The **Infrastructure** check shows the plan in its summary.
2. Merge it if the plan is right. The merge plans again, then applies.

The workflow stops if a plan would delete or replace anything. It can also be started by hand:
**Actions > Infrastructure > Run workflow**.
