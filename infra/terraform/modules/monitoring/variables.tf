variable "name" { type = string }
variable "resource_group_name" { type = string }
variable "location" { type = string }
variable "retention_days" { type = number }
variable "alert_email" { type = string }
variable "alerts_enabled" { type = bool }
variable "tags" { type = map(string) }

variable "pagerduty_webhook_url" {
  type      = string
  sensitive = true
}
