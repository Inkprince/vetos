resource "azurerm_key_vault" "main" {
  name                          = var.name
  resource_group_name           = var.resource_group_name
  location                      = var.location
  tenant_id                     = var.tenant_id
  sku_name                      = "standard"
  rbac_authorization_enabled    = true
  purge_protection_enabled      = true
  soft_delete_retention_days    = 90
  public_network_access_enabled = length(var.allowed_ips) > 0
  tags                          = var.tags

  network_acls {
    default_action = "Deny"
    bypass         = "AzureServices"
    ip_rules       = var.allowed_ips
  }
}

resource "azurerm_role_assignment" "deployer" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = var.deployer_object_id
}

resource "azurerm_role_assignment" "app" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = var.app_principal_id
}

# Generated here and never rotated by accident: losing the field key loses the encrypted data.
resource "random_bytes" "field_key" {
  length = 32

  lifecycle {
    prevent_destroy = true
  }
}

resource "random_password" "generated" {
  for_each = toset(["file-signing-secret", "session-secret"])
  length   = 64
  special  = false
}

locals {
  external_names = nonsensitive(toset(keys(var.external_secrets)))
  internal = merge(
    var.secrets,
    { "field-encryption-key" = random_bytes.field_key.base64 },
    { for k, v in random_password.generated : k => v.result },
  )
  internal_names = toset(concat(
    ["migration-database-url", "database-url", "privileged-database-url", "redis-url"],
    ["field-encryption-key", "file-signing-secret", "session-secret"],
  ))
}

resource "azurerm_key_vault_secret" "internal" {
  for_each     = local.internal_names
  name         = each.value
  value        = local.internal[each.value]
  key_vault_id = azurerm_key_vault.main.id
  content_type = "text/plain"
  depends_on   = [azurerm_role_assignment.deployer]
}

resource "azurerm_key_vault_secret" "external" {
  for_each     = local.external_names
  name         = each.value
  value        = var.external_secrets[each.value]
  key_vault_id = azurerm_key_vault.main.id
  content_type = "text/plain"
  # Third-party keys rotate quarterly; the expiry raises a Key Vault event before then.
  expiration_date = timeadd(plantimestamp(), "2880h")
  depends_on      = [azurerm_role_assignment.deployer]

  lifecycle {
    ignore_changes = [expiration_date]
  }
}

resource "azurerm_private_endpoint" "vault" {
  name                = "${var.name}-vault"
  resource_group_name = var.resource_group_name
  location            = var.location
  subnet_id           = var.private_link_subnet_id
  tags                = var.tags

  private_service_connection {
    name                           = "vault"
    private_connection_resource_id = azurerm_key_vault.main.id
    subresource_names              = ["vault"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "vault"
    private_dns_zone_ids = [var.vault_dns_zone_id]
  }
}

resource "azurerm_monitor_diagnostic_setting" "vault" {
  name                       = "audit"
  target_resource_id         = azurerm_key_vault.main.id
  log_analytics_workspace_id = var.log_analytics_workspace_id

  enabled_log {
    category = "AuditEvent"
  }
}
