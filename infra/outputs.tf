output "d1_database_id" {
  value = cloudflare_d1_database.main.id
}

output "oauth_kv_id" {
  value = cloudflare_workers_kv_namespace.oauth.id
}
