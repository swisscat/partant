resource "cloudflare_d1_database" "main" {
  account_id   = var.account_id
  name         = "partant"
  jurisdiction = "eu"

  read_replication = {
    mode = "disabled"
  }

  lifecycle {
    prevent_destroy = true
  }
}

# Holds Claude's OAuth tokens.
resource "cloudflare_workers_kv_namespace" "oauth" {
  account_id   = var.account_id
  title        = "partant-oauth"
  jurisdiction = "eu"

  lifecycle {
    prevent_destroy = true
  }
}

# Holds the encrypted nightly backups of the database.
resource "cloudflare_r2_bucket" "backups" {
  account_id   = var.account_id
  name         = "partant-backups"
  jurisdiction = "eu"

  lifecycle {
    prevent_destroy = true
  }
}
