variable "name" { type = string }
variable "resource_group_name" { type = string }
variable "location" { type = string }
variable "tenant_id" { type = string }
variable "deployer_object_id" { type = string }
variable "app_principal_id" { type = string }
variable "allowed_ips" { type = list(string) }
variable "private_link_subnet_id" { type = string }
variable "vault_dns_zone_id" { type = string }
variable "log_analytics_workspace_id" { type = string }
variable "tags" { type = map(string) }

variable "secrets" {
  type      = map(string)
  sensitive = true
}

variable "external_secrets" {
  type      = map(string)
  sensitive = true
}
