resource "azurerm_storage_account" "files" {
  name                            = var.name
  resource_group_name             = var.resource_group_name
  location                        = var.location
  account_tier                    = "Standard"
  account_replication_type        = var.replication
  min_tls_version                 = "TLS1_2"
  https_traffic_only_enabled      = true
  allow_nested_items_to_be_public = false
  # Managed identity only: there is no account key to leak.
  shared_access_key_enabled         = false
  default_to_oauth_authentication   = true
  infrastructure_encryption_enabled = true
  # Browsers use short-lived user delegation SAS links, so the public endpoint stays reachable.
  public_network_access_enabled = true
  tags                          = var.tags

  blob_properties {
    versioning_enabled = true

    delete_retention_policy {
      days = 30
    }
    container_delete_retention_policy {
      days = 30
    }
    cors_rule {
      allowed_origins    = var.allowed_origins
      allowed_methods    = ["GET", "PUT"]
      allowed_headers    = ["content-type", "x-ms-blob-type"]
      exposed_headers    = ["etag"]
      max_age_in_seconds = 600
    }
  }
}

resource "azurerm_storage_container" "main" {
  for_each              = toset(["quarantine", "clean"])
  name                  = each.value
  storage_account_id    = azurerm_storage_account.files.id
  container_access_type = "private"
}

# Nothing should wait in quarantine: the scan takes seconds and abandoned uploads are worthless.
resource "azurerm_storage_management_policy" "main" {
  storage_account_id = azurerm_storage_account.files.id

  rule {
    name    = "expire-quarantine"
    enabled = true
    filters {
      blob_types   = ["blockBlob"]
      prefix_match = ["quarantine/"]
    }
    actions {
      base_blob {
        delete_after_days_since_modification_greater_than = 2
      }
    }
  }

  rule {
    name    = "expire-old-versions"
    enabled = true
    filters {
      blob_types = ["blockBlob"]
    }
    actions {
      version {
        delete_after_days_since_creation = 90
      }
    }
  }
}

resource "azurerm_role_assignment" "data" {
  scope                = azurerm_storage_account.files.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = var.app_principal_id
}

# Needed to issue user delegation SAS links.
resource "azurerm_role_assignment" "delegator" {
  scope                = azurerm_storage_account.files.id
  role_definition_name = "Storage Blob Delegator"
  principal_id         = var.app_principal_id
}

resource "azurerm_private_endpoint" "blob" {
  name                = "${var.name}-blob"
  resource_group_name = var.resource_group_name
  location            = var.location
  subnet_id           = var.private_link_subnet_id
  tags                = var.tags

  private_service_connection {
    name                           = "blob"
    private_connection_resource_id = azurerm_storage_account.files.id
    subresource_names              = ["blob"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "blob"
    private_dns_zone_ids = [var.blob_dns_zone_id]
  }
}

resource "azurerm_monitor_diagnostic_setting" "blob" {
  name                       = "access"
  target_resource_id         = "${azurerm_storage_account.files.id}/blobServices/default"
  log_analytics_workspace_id = var.log_analytics_workspace_id

  enabled_log {
    category = "StorageRead"
  }
  enabled_log {
    category = "StorageWrite"
  }
  enabled_log {
    category = "StorageDelete"
  }
}
