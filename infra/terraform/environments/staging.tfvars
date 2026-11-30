environment = "staging"
web_url     = "https://app.staging.vetos.example"
portal_url  = "https://my.staging.vetos.example"
api_url     = "https://api.staging.vetos.example"
email_from  = "no-reply@vetos.example"
alert_email = "oncall@vetos.example"

oidc = {
  issuer           = "https://vetos-staging.au.auth0.com"
  audience         = "https://api.vetos.example"
  web_client_id    = "replace-with-auth0-web-client-id"
  portal_client_id = "replace-with-auth0-portal-client-id"
  claim_namespace  = "https://vetos.app/"
  management       = true
}

app_service_sku            = "P0v3"
worker_service_sku         = "P0v3"
min_instances              = 1
max_instances              = 2
postgres_sku               = "GP_Standard_D2ds_v5"
postgres_high_availability = false
postgres_backup_days       = 7
geo_redundant_backups      = true
redis_sku                  = "Standard"
redis_capacity             = 0
log_retention_days         = 30
alerts_enabled             = true
