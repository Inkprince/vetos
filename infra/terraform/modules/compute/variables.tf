variable "name" { type = string }
variable "registry_name" { type = string }
variable "resource_group_name" { type = string }
variable "location" { type = string }
variable "app_subnet_id" { type = string }
variable "jobs_subnet_id" { type = string }
variable "identity_id" { type = string }
variable "identity_client_id" { type = string }
variable "identity_principal_id" { type = string }
variable "plan_sku" { type = string }
variable "worker_plan_sku" { type = string }
variable "min_instances" { type = number }
variable "max_instances" { type = number }
variable "image_tag" { type = string }
variable "web_url" { type = string }
variable "portal_url" { type = string }
variable "api_url" { type = string }
variable "web_hostname" { type = string }
variable "portal_hostname" { type = string }
variable "api_hostname" { type = string }
variable "email_from" { type = string }
variable "storage_account_name" { type = string }
variable "key_vault_uri" { type = string }
variable "secret_uris" { type = map(string) }
variable "workspace_id" { type = string }
variable "action_group_id" { type = string }
variable "tags" { type = map(string) }

variable "app_insights" {
  type      = string
  sensitive = true
}

variable "oidc" {
  type = object({
    issuer           = string
    audience         = string
    web_client_id    = string
    portal_client_id = string
    claim_namespace  = string
    management       = bool
  })
}
