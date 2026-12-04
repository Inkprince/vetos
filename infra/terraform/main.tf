terraform {
  required_version = ">= 1.9"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.15"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }
}

provider "azurerm" {
  storage_use_azuread = true

  features {
    key_vault {
      purge_soft_delete_on_destroy = false
    }
    resource_group {
      prevent_deletion_if_contains_resources = true
    }
  }
}

data "azurerm_client_config" "current" {}

locals {
  name = "vetos-${var.environment}"
  # Globally unique names cannot contain hyphens or be long.
  unique = "vetos${var.environment}${random_string.suffix.result}"
  tags = {
    application = "vetos"
    environment = var.environment
    managed_by  = "terraform"
  }
}

resource "random_string" "suffix" {
  length  = 5
  special = false
  upper   = false
}

resource "azurerm_resource_group" "main" {
  name     = "${local.name}-rg"
  location = var.region
  tags     = local.tags
}

module "networking" {
  source              = "./modules/networking"
  name                = local.name
  resource_group_name = azurerm_resource_group.main.name
  location            = var.region
  address_space       = var.address_space
  tags                = local.tags
}

module "identity" {
  source              = "./modules/identity"
  name                = local.name
  resource_group_name = azurerm_resource_group.main.name
  location            = var.region
  tags                = local.tags
}

module "monitoring" {
  source                = "./modules/monitoring"
  name                  = local.name
  resource_group_name   = azurerm_resource_group.main.name
  location              = var.region
  retention_days        = var.log_retention_days
  alert_email           = var.alert_email
  pagerduty_webhook_url = var.pagerduty_webhook_url
  alerts_enabled        = var.alerts_enabled
  tags                  = local.tags
}

module "database" {
  source                       = "./modules/database"
  name                         = local.name
  resource_group_name          = azurerm_resource_group.main.name
  location                     = var.region
  subnet_id                    = module.networking.database_subnet_id
  private_dns_zone_id          = module.networking.postgres_dns_zone_id
  endpoint_subnet_id           = module.networking.endpoint_subnet_id
  redis_dns_zone_id            = module.networking.redis_dns_zone_id
  sku_name                     = var.postgres_sku
  storage_mb                   = var.postgres_storage_mb
  high_availability            = var.postgres_high_availability
  backup_retention_days        = var.postgres_backup_days
  geo_redundant_backup_enabled = var.geo_redundant_backups
  redis_sku                    = var.redis_sku
  redis_capacity               = var.redis_capacity
  password_version             = var.password_version
  log_analytics_workspace_id   = module.monitoring.workspace_id
  tags                         = local.tags
}

module "storage" {
  source                     = "./modules/storage"
  name                       = substr("${local.unique}files", 0, 24)
  resource_group_name        = azurerm_resource_group.main.name
  location                   = var.region
  replication                = var.geo_redundant_backups ? "GRS" : "LRS"
  allowed_origins            = [var.web_url, var.portal_url]
  app_principal_id           = module.identity.app_principal_id
  private_link_subnet_id     = module.networking.endpoint_subnet_id
  blob_dns_zone_id           = module.networking.blob_dns_zone_id
  log_analytics_workspace_id = module.monitoring.workspace_id
  tags                       = local.tags
}

module "keyvault" {
  source                     = "./modules/keyvault"
  name                       = substr("${local.unique}kv", 0, 24)
  resource_group_name        = azurerm_resource_group.main.name
  location                   = var.region
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  deployer_object_id         = data.azurerm_client_config.current.object_id
  app_principal_id           = module.identity.app_principal_id
  allowed_ips                = var.deployer_ips
  private_link_subnet_id     = module.networking.endpoint_subnet_id
  vault_dns_zone_id          = module.networking.vault_dns_zone_id
  log_analytics_workspace_id = module.monitoring.workspace_id
  tags                       = local.tags

  secrets = {
    "migration-database-url"  = module.database.migration_url
    "database-url"            = module.database.app_url
    "privileged-database-url" = module.database.privileged_url
    "redis-url"               = module.database.redis_url
  }
  external_secrets = var.external_secrets
}

module "compute" {
  source                = "./modules/compute"
  name                  = local.name
  registry_name         = "${local.unique}acr"
  resource_group_name   = azurerm_resource_group.main.name
  location              = var.region
  app_subnet_id         = module.networking.app_subnet_id
  jobs_subnet_id        = module.networking.jobs_subnet_id
  identity_id           = module.identity.app_identity_id
  identity_client_id    = module.identity.app_client_id
  identity_principal_id = module.identity.app_principal_id
  plan_sku              = var.app_service_sku
  worker_plan_sku       = var.worker_service_sku
  min_instances         = var.min_instances
  max_instances         = var.max_instances
  image_tag             = var.image_tag
  web_url               = var.web_url
  portal_url            = var.portal_url
  api_url               = var.api_url
  web_hostname          = replace(var.web_url, "https://", "")
  portal_hostname       = replace(var.portal_url, "https://", "")
  api_hostname          = replace(var.api_url, "https://", "")
  oidc                  = var.oidc
  email_from            = var.email_from
  storage_account_name  = module.storage.account_name
  key_vault_uri         = module.keyvault.uri
  secret_uris           = module.keyvault.secret_uris
  app_insights          = module.monitoring.app_insights_connection_string
  workspace_id          = module.monitoring.workspace_id
  action_group_id       = module.monitoring.action_group_id
  tags                  = local.tags
}
