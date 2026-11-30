variable "environment" {
  description = "Short environment name: dev, staging or production."
  type        = string

  validation {
    condition     = can(regex("^[a-z]{2,10}$", var.environment))
    error_message = "Use 2 to 10 lowercase letters."
  }
}

variable "region" {
  description = "All resources live in one Azure region. Backups are geo-redundant."
  type        = string
  default     = "australiaeast"
}

variable "address_space" {
  type    = string
  default = "10.40.0.0/16"
}

variable "web_url" {
  type = string
}

variable "portal_url" {
  type = string
}

variable "api_url" {
  type = string
}

variable "image_tag" {
  description = "Image tag for the first deployment. The pipeline changes it afterwards."
  type        = string
  default     = "latest"
}

variable "app_service_sku" {
  description = "P-series: deployment slots and autoscale need at least Standard."
  type        = string
  default     = "P0v3"
}

variable "worker_service_sku" {
  type    = string
  default = "P0v3"
}

variable "min_instances" {
  type    = number
  default = 1
}

variable "max_instances" {
  type    = number
  default = 3
}

variable "postgres_sku" {
  description = "General Purpose or Memory Optimised; PgBouncer is not offered on Burstable."
  type        = string
  default     = "GP_Standard_D2ds_v5"
}

variable "postgres_storage_mb" {
  type    = number
  default = 32768
}

variable "postgres_high_availability" {
  type    = bool
  default = false
}

variable "postgres_backup_days" {
  type    = number
  default = 7
}

variable "geo_redundant_backups" {
  type    = bool
  default = true
}

variable "redis_sku" {
  description = "Standard or Premium. Basic has no SLA and loses queued jobs on maintenance."
  type        = string
  default     = "Standard"
}

variable "redis_capacity" {
  type    = number
  default = 0
}

variable "password_version" {
  description = "Increase to rotate every database password."
  type        = number
  default     = 1
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "alerts_enabled" {
  type    = bool
  default = true
}

variable "alert_email" {
  type = string
}

variable "pagerduty_webhook_url" {
  description = "PagerDuty events URL for critical alerts. Empty sends email only."
  type        = string
  default     = ""
  sensitive   = true
}

variable "deployer_ips" {
  description = "Addresses allowed to reach Key Vault while applying, for example the CI runner."
  type        = list(string)
  default     = []
}

variable "email_from" {
  type = string
}

variable "oidc" {
  description = "Identity provider settings. Client secrets belong in external_secrets."
  type = object({
    issuer           = string
    audience         = string
    web_client_id    = string
    portal_client_id = string
    claim_namespace  = string
    management       = bool
  })
}

variable "external_secrets" {
  description = "Third-party credentials, from TF_VAR_external_secrets. Keys: oidc-client-secret, sendgrid-api-key, twilio-account-sid, twilio-auth-token, twilio-from, stripe-secret-key, stripe-webhook-secret, auth0-management-client-id, auth0-management-client-secret."
  type        = map(string)
  sensitive   = true
  default     = {}
}
