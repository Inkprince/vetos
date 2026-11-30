resource "azurerm_container_registry" "main" {
  name                = var.registry_name
  resource_group_name = var.resource_group_name
  location            = var.location
  sku                 = "Standard"
  admin_enabled       = false
  tags                = var.tags
}

resource "azurerm_role_assignment" "pull" {
  scope                = azurerm_container_registry.main.id
  role_definition_name = "AcrPull"
  principal_id         = var.identity_principal_id
}

resource "azurerm_service_plan" "main" {
  name                = "${var.name}-plan"
  resource_group_name = var.resource_group_name
  location            = var.location
  os_type             = "Linux"
  sku_name            = var.plan_sku
  worker_count        = var.min_instances
  tags                = var.tags

  lifecycle {
    ignore_changes = [worker_count]
  }
}

# Workers scale on their own: a burst of reminders must not slow a consultation down.
resource "azurerm_service_plan" "worker" {
  name                = "${var.name}-worker-plan"
  resource_group_name = var.resource_group_name
  location            = var.location
  os_type             = "Linux"
  sku_name            = var.worker_plan_sku
  tags                = var.tags
}

locals {
  secret = { for k, uri in var.secret_uris : k => "@Microsoft.KeyVault(SecretUri=${uri})" }

  shared_settings = {
    NODE_ENV                              = "production"
    APP_ENV                               = "production"
    AZURE_CLIENT_ID                       = var.identity_client_id
    APPLICATIONINSIGHTS_CONNECTION_STRING = var.app_insights
    WEBSITES_ENABLE_APP_SERVICE_STORAGE   = "false"
    DOCKER_ENABLE_CI                      = "false"
    OIDC_ISSUER                           = var.oidc.issuer
    OIDC_AUDIENCE                         = var.oidc.audience
    OIDC_CLAIM_NAMESPACE                  = var.oidc.claim_namespace
    WEB_URL                               = var.web_url
    PORTAL_URL                            = var.portal_url
    API_PUBLIC_URL                        = var.api_url
  }

  backend_settings = merge(local.shared_settings, {
    PORT                           = "4000"
    WEBSITES_PORT                  = "4000"
    DATABASE_URL                   = local.secret["database-url"]
    PRIVILEGED_DATABASE_URL        = local.secret["privileged-database-url"]
    REDIS_URL                      = local.secret["redis-url"]
    FIELD_ENCRYPTION_KEY           = local.secret["field-encryption-key"]
    FILE_SIGNING_SECRET            = local.secret["file-signing-secret"]
    STORAGE_PROVIDER               = "azure"
    AZURE_STORAGE_ACCOUNT          = var.storage_account_name
    EMAIL_PROVIDER                 = "sendgrid"
    EMAIL_FROM                     = var.email_from
    SENDGRID_API_KEY               = lookup(local.secret, "sendgrid-api-key", "")
    SMS_PROVIDER                   = "twilio"
    TWILIO_ACCOUNT_SID             = lookup(local.secret, "twilio-account-sid", "")
    TWILIO_AUTH_TOKEN              = lookup(local.secret, "twilio-auth-token", "")
    TWILIO_FROM                    = lookup(local.secret, "twilio-from", "")
    PAYMENTS_PROVIDER              = "stripe"
    STRIPE_SECRET_KEY              = lookup(local.secret, "stripe-secret-key", "")
    STRIPE_WEBHOOK_SECRET          = lookup(local.secret, "stripe-webhook-secret", "")
    SCANNER_PROVIDER               = "clamav"
    CLAMAV_HOST                    = azurerm_container_group.clamav.ip_address
    IDENTITY_PROVIDER              = var.oidc.management ? "auth0" : "none"
    AUTH0_MANAGEMENT_CLIENT_ID     = lookup(local.secret, "auth0-management-client-id", "")
    AUTH0_MANAGEMENT_CLIENT_SECRET = lookup(local.secret, "auth0-management-client-secret", "")
  })

  frontend_settings = merge(local.shared_settings, {
    PORT               = "3000"
    WEBSITES_PORT      = "3000"
    API_URL            = "https://${var.name}-api.azurewebsites.net"
    SESSION_SECRET     = local.secret["session-secret"]
    OIDC_CLIENT_SECRET = lookup(local.secret, "oidc-client-secret", "")
    PAYMENTS_PROVIDER  = "stripe"
    STORAGE_ORIGIN     = "https://${var.storage_account_name}.blob.core.windows.net"
  })

  apps = {
    api = {
      image    = "vetos-api"
      plan_id  = azurerm_service_plan.main.id
      health   = "/health/ready"
      command  = ""
      hostname = var.api_hostname
      settings = merge(local.backend_settings, { RUN_WORKER_IN_API = "false" })
    }
    worker = {
      image    = "vetos-api"
      plan_id  = azurerm_service_plan.worker.id
      health   = "/"
      command  = "node --enable-source-maps apps/api/dist/worker.js"
      hostname = ""
      settings = local.backend_settings
    }
    web = {
      image    = "vetos-web"
      plan_id  = azurerm_service_plan.main.id
      health   = "/login"
      command  = ""
      hostname = var.web_hostname
      settings = merge(local.frontend_settings, { OIDC_CLIENT_ID = var.oidc.web_client_id })
    }
    portal = {
      image    = "vetos-portal"
      plan_id  = azurerm_service_plan.main.id
      health   = "/login"
      command  = ""
      hostname = var.portal_hostname
      settings = merge(local.frontend_settings, {
        OIDC_CLIENT_ID        = var.oidc.web_client_id
        OIDC_PORTAL_CLIENT_ID = var.oidc.portal_client_id
      })
    }
  }
}

resource "azurerm_linux_web_app" "main" {
  for_each                                       = local.apps
  name                                           = "${var.name}-${each.key}"
  resource_group_name                            = var.resource_group_name
  location                                       = var.location
  service_plan_id                                = each.value.plan_id
  https_only                                     = true
  virtual_network_subnet_id                      = var.app_subnet_id
  key_vault_reference_identity_id                = var.identity_id
  ftp_publish_basic_authentication_enabled       = false
  webdeploy_publish_basic_authentication_enabled = false
  app_settings                                   = each.value.settings
  tags                                           = var.tags

  identity {
    type         = "UserAssigned"
    identity_ids = [var.identity_id]
  }

  site_config {
    always_on                                     = true
    http2_enabled                                 = true
    minimum_tls_version                           = "1.2"
    ftps_state                                    = "Disabled"
    vnet_route_all_enabled                        = true
    health_check_path                             = each.value.health
    health_check_eviction_time_in_min             = 2
    app_command_line                              = each.value.command
    container_registry_use_managed_identity       = true
    container_registry_managed_identity_client_id = var.identity_client_id

    application_stack {
      docker_image_name   = "${each.value.image}:${var.image_tag}"
      docker_registry_url = "https://${azurerm_container_registry.main.login_server}"
    }
  }

  logs {
    http_logs {
      file_system {
        retention_in_days = 3
        retention_in_mb   = 35
      }
    }
  }

  lifecycle {
    # The pipeline owns the running image.
    ignore_changes = [site_config[0].application_stack[0].docker_image_name]
  }

  depends_on = [azurerm_role_assignment.pull]
}

# Every release starts here, is health-checked, and is then swapped into place.
resource "azurerm_linux_web_app_slot" "next" {
  for_each                                       = local.apps
  name                                           = "next"
  app_service_id                                 = azurerm_linux_web_app.main[each.key].id
  https_only                                     = true
  virtual_network_subnet_id                      = var.app_subnet_id
  key_vault_reference_identity_id                = var.identity_id
  ftp_publish_basic_authentication_enabled       = false
  webdeploy_publish_basic_authentication_enabled = false
  app_settings                                   = each.value.settings
  tags                                           = var.tags

  identity {
    type         = "UserAssigned"
    identity_ids = [var.identity_id]
  }

  site_config {
    always_on                                     = each.key != "worker"
    http2_enabled                                 = true
    minimum_tls_version                           = "1.2"
    ftps_state                                    = "Disabled"
    vnet_route_all_enabled                        = true
    health_check_path                             = each.value.health
    health_check_eviction_time_in_min             = 2
    app_command_line                              = each.value.command
    container_registry_use_managed_identity       = true
    container_registry_managed_identity_client_id = var.identity_client_id

    application_stack {
      docker_image_name   = "${each.value.image}:${var.image_tag}"
      docker_registry_url = "https://${azurerm_container_registry.main.login_server}"
    }
  }

  lifecycle {
    ignore_changes = [site_config[0].application_stack[0].docker_image_name]
  }
}

resource "azurerm_app_service_custom_hostname_binding" "main" {
  for_each            = { for k, a in local.apps : k => a.hostname if a.hostname != "" && !endswith(a.hostname, ".azurewebsites.net") }
  hostname            = each.value
  app_service_name    = azurerm_linux_web_app.main[each.key].name
  resource_group_name = var.resource_group_name

  lifecycle {
    ignore_changes = [ssl_state, thumbprint]
  }
}

resource "azurerm_app_service_managed_certificate" "main" {
  for_each                   = azurerm_app_service_custom_hostname_binding.main
  custom_hostname_binding_id = each.value.id
}

resource "azurerm_app_service_certificate_binding" "main" {
  for_each            = azurerm_app_service_custom_hostname_binding.main
  hostname_binding_id = each.value.id
  certificate_id      = azurerm_app_service_managed_certificate.main[each.key].id
  ssl_state           = "SniEnabled"
}

resource "azurerm_monitor_diagnostic_setting" "app" {
  for_each                   = azurerm_linux_web_app.main
  name                       = "logs"
  target_resource_id         = each.value.id
  log_analytics_workspace_id = var.workspace_id

  enabled_log {
    category = "AppServiceConsoleLogs"
  }
  enabled_log {
    category = "AppServiceHTTPLogs"
  }
}

resource "azurerm_monitor_autoscale_setting" "main" {
  name                = "${var.name}-autoscale"
  resource_group_name = var.resource_group_name
  location            = var.location
  target_resource_id  = azurerm_service_plan.main.id
  tags                = var.tags

  profile {
    name = "cpu"

    capacity {
      default = var.min_instances
      minimum = var.min_instances
      maximum = var.max_instances
    }

    rule {
      metric_trigger {
        metric_name        = "CpuPercentage"
        metric_resource_id = azurerm_service_plan.main.id
        time_grain         = "PT1M"
        statistic          = "Average"
        time_window        = "PT5M"
        time_aggregation   = "Average"
        operator           = "GreaterThan"
        threshold          = 70
      }
      scale_action {
        direction = "Increase"
        type      = "ChangeCount"
        value     = "1"
        cooldown  = "PT5M"
      }
    }

    rule {
      metric_trigger {
        metric_name        = "CpuPercentage"
        metric_resource_id = azurerm_service_plan.main.id
        time_grain         = "PT1M"
        statistic          = "Average"
        time_window        = "PT10M"
        time_aggregation   = "Average"
        operator           = "LessThan"
        threshold          = 35
      }
      scale_action {
        direction = "Decrease"
        type      = "ChangeCount"
        value     = "1"
        cooldown  = "PT10M"
      }
    }
  }
}

# Malware scanner. Private address, reachable only from the application subnet.
resource "azurerm_container_group" "clamav" {
  name                = "${var.name}-clamav"
  resource_group_name = var.resource_group_name
  location            = var.location
  os_type             = "Linux"
  ip_address_type     = "Private"
  subnet_ids          = [var.jobs_subnet_id]
  restart_policy      = "Always"
  tags                = var.tags

  container {
    name   = "clamav"
    image  = "clamav/clamav:1.4"
    cpu    = 1
    memory = 3

    ports {
      port     = 3310
      protocol = "TCP"
    }

    liveness_probe {
      exec                  = ["clamdcheck.sh"]
      initial_delay_seconds = 300
      period_seconds        = 60
    }
  }
}

resource "azurerm_monitor_metric_alert" "unhealthy" {
  for_each            = azurerm_linux_web_app.main
  name                = "${var.name}-${each.key}-unhealthy"
  resource_group_name = var.resource_group_name
  scopes              = [each.value.id]
  description         = "Fewer than 100% of ${each.key} instances pass their health check."
  severity            = 1
  frequency           = "PT1M"
  window_size         = "PT5M"
  tags                = var.tags

  criteria {
    metric_namespace = "Microsoft.Web/sites"
    metric_name      = "HealthCheckStatus"
    aggregation      = "Average"
    operator         = "LessThan"
    threshold        = 100
  }

  action {
    action_group_id = var.action_group_id
  }
}
