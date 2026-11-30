output "uri" { value = azurerm_key_vault.main.vault_uri }

# Versionless, so a rotated secret is picked up without a deployment.
output "secret_uris" {
  value = merge(
    { for k, s in azurerm_key_vault_secret.internal : k => s.versionless_id },
    { for k, s in azurerm_key_vault_secret.external : k => s.versionless_id },
  )
}
