output "resource_group" {
  value = azurerm_resource_group.main.name
}

output "registry" {
  value = module.compute.registry_login_server
}

output "app_names" {
  description = "App Service names, for the deployment workflow."
  value       = module.compute.app_names
}

output "default_hostnames" {
  description = "Point the CNAME of each custom domain here."
  value       = module.compute.default_hostnames
}

output "jobs_subnet_id" {
  description = "Subnet for one-off migration containers."
  value       = module.networking.jobs_subnet_id
}

output "app_identity_id" {
  value = module.identity.app_identity_id
}

output "app_identity_client_id" {
  value = module.identity.app_client_id
}

output "key_vault_uri" {
  value = module.keyvault.uri
}

output "postgres_fqdn" {
  value = module.database.fqdn
}

output "storage_account" {
  value = module.storage.account_name
}
