locals {
  host = azurerm_postgresql_flexible_server.main.fqdn
  name = azurerm_postgresql_flexible_server_database.vetos.name
}

output "fqdn" { value = local.host }

# Migrations use session features (advisory locks), so they connect directly on 5432.
output "migration_url" {
  value     = "postgres://vetos_admin:${random_password.postgres["admin"].result}@${local.host}:5432/${local.name}?sslmode=require"
  sensitive = true
}

# Application traffic goes through PgBouncer on 6432.
output "app_url" {
  value     = "postgres://vetos_app_login:${random_password.postgres["app"].result}@${local.host}:6432/${local.name}"
  sensitive = true
}

output "privileged_url" {
  value     = "postgres://vetos_privileged_login:${random_password.postgres["privileged"].result}@${local.host}:6432/${local.name}"
  sensitive = true
}

output "redis_url" {
  value     = "rediss://:${urlencode(azurerm_redis_cache.main.primary_access_key)}@${azurerm_redis_cache.main.hostname}:${azurerm_redis_cache.main.ssl_port}"
  sensitive = true
}
