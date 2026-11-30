output "app_subnet_id" { value = azurerm_subnet.app.id }
output "database_subnet_id" { value = azurerm_subnet.database.id }
output "endpoint_subnet_id" { value = azurerm_subnet.endpoints.id }
output "jobs_subnet_id" { value = azurerm_subnet.jobs.id }

# Waiting for the links means nothing resolves a name before the network can.
output "postgres_dns_zone_id" {
  value      = azurerm_private_dns_zone.main["postgres"].id
  depends_on = [azurerm_private_dns_zone_virtual_network_link.main]
}
output "redis_dns_zone_id" {
  value      = azurerm_private_dns_zone.main["redis"].id
  depends_on = [azurerm_private_dns_zone_virtual_network_link.main]
}
output "blob_dns_zone_id" {
  value      = azurerm_private_dns_zone.main["blob"].id
  depends_on = [azurerm_private_dns_zone_virtual_network_link.main]
}
output "vault_dns_zone_id" {
  value      = azurerm_private_dns_zone.main["vault"].id
  depends_on = [azurerm_private_dns_zone_virtual_network_link.main]
}
