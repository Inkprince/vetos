resource "azurerm_log_analytics_workspace" "main" {
  name                = "${var.name}-logs"
  resource_group_name = var.resource_group_name
  location            = var.location
  sku                 = "PerGB2018"
  retention_in_days   = var.retention_days
  tags                = var.tags
}

resource "azurerm_application_insights" "main" {
  name                = "${var.name}-insights"
  resource_group_name = var.resource_group_name
  location            = var.location
  workspace_id        = azurerm_log_analytics_workspace.main.id
  application_type    = "Node.JS"
  retention_in_days   = var.retention_days
  tags                = var.tags
}

resource "azurerm_monitor_action_group" "main" {
  name                = "${var.name}-oncall"
  resource_group_name = var.resource_group_name
  short_name          = "vetos"
  tags                = var.tags

  email_receiver {
    name                    = "oncall"
    email_address           = var.alert_email
    use_common_alert_schema = true
  }

  dynamic "webhook_receiver" {
    for_each = nonsensitive(var.pagerduty_webhook_url) == "" ? [] : [1]
    content {
      name                    = "pagerduty"
      service_uri             = var.pagerduty_webhook_url
      use_common_alert_schema = true
    }
  }
}

locals {
  # 0 critical, 1 error, 2 warning, 3 informational.
  alerts = {
    error-rate = {
      severity    = 1
      frequency   = "PT1M"
      window      = "PT5M"
      description = "More than 5% of GraphQL operations failed over 5 minutes. Runbook: docs/runbooks/README.md"
      threshold   = 5
      operator    = "GreaterThan"
      query       = <<-KQL
        let total = toscalar(customMetrics | where name == "vetos.graphql.duration" | summarize sum(valueCount));
        let failed = toscalar(customMetrics | where name == "vetos.graphql.errors" | summarize sum(valueSum));
        print value = iff(total > 20, 100.0 * failed / total, 0.0)
      KQL
    }
    latency-p95 = {
      severity    = 2
      frequency   = "PT5M"
      window      = "PT10M"
      description = "95th percentile request time is above 500 ms over 10 minutes."
      threshold   = 500
      operator    = "GreaterThan"
      query       = <<-KQL
        requests | where name has "/graphql" | summarize value = coalesce(percentile(duration, 95), 0.0)
      KQL
    }
    queue-depth = {
      severity    = 2
      frequency   = "PT5M"
      window      = "PT10M"
      description = "More than 100 jobs are waiting. Scale the worker plan out."
      threshold   = 100
      operator    = "GreaterThan"
      query       = <<-KQL
        customMetrics | where name == "vetos.queue.depth" | summarize value = coalesce(avg(value), 0.0)
      KQL
    }
    database-pool = {
      severity    = 2
      frequency   = "PT5M"
      window      = "PT10M"
      description = "Database connection pool use is above 80%."
      threshold   = 80
      operator    = "GreaterThan"
      query       = <<-KQL
        customMetrics | where name == "vetos.db.pool.utilisation" | summarize value = coalesce(avg(value), 0.0)
      KQL
    }
    dead-letters = {
      severity    = 2
      frequency   = "PT5M"
      window      = "PT15M"
      description = "Jobs are failing for good. Open Settings, Background jobs in the clinic dashboard."
      threshold   = 5
      operator    = "GreaterThan"
      query       = <<-KQL
        traces | where message has "job.dead_letter" | summarize value = toreal(count())
      KQL
    }
    reminders-stopped = {
      severity    = 0
      frequency   = "PT15M"
      window      = "PT30M"
      description = "No reminder was delivered for 30 minutes during business hours."
      threshold   = 1
      operator    = "LessThan"
      # 22:00 to 08:00 UTC is 8 am to 6 pm across Australia. Outside it the query reports a pass.
      query = <<-KQL
        let hour = datetime_part("hour", now());
        let sent = toscalar(customMetrics | where name == "vetos.reminders.sent" | summarize coalesce(sum(valueSum), 0.0));
        print value = iff(hour >= 22 or hour < 8, sent, 1.0)
      KQL
    }
  }
}

resource "azurerm_monitor_scheduled_query_rules_alert_v2" "main" {
  for_each                         = local.alerts
  name                             = "${var.name}-${each.key}"
  resource_group_name              = var.resource_group_name
  location                         = var.location
  scopes                           = [azurerm_application_insights.main.id]
  description                      = each.value.description
  severity                         = each.value.severity
  enabled                          = var.alerts_enabled
  evaluation_frequency             = each.value.frequency
  window_duration                  = each.value.window
  auto_mitigation_enabled          = true
  workspace_alerts_storage_enabled = false
  tags                             = var.tags

  criteria {
    query                   = each.value.query
    time_aggregation_method = "Maximum"
    metric_measure_column   = "value"
    operator                = each.value.operator
    threshold               = each.value.threshold
  }

  action {
    action_groups = [azurerm_monitor_action_group.main.id]
  }
}
