environment = "production"
web_url     = "https://app.vetos.example"
portal_url  = "https://my.vetos.example"
api_url     = "https://api.vetos.example"
email_from  = "no-reply@vetos.example"
alert_email = "oncall@vetos.example"

oidc = {
  issuer           = "https://vetos-production.au.auth0.com"
  audience         = "https://api.vetos.example"
  web_client_id    = "replace-with-auth0-web-client-id"
  portal_client_id = "replace-with-auth0-portal-client-id"
  claim_namespace  = "https://vetos.app/"
  management       = true
}

app_service_sku            = "P1v3"
worker_service_sku         = "P0v3"
min_instances              = 2
max_instances              = 6
postgres_sku               = "GP_Standard_D4ds_v5"
postgres_storage_mb        = 131072
postgres_high_availability = true
postgres_backup_days       = 35
geo_redundant_backups      = true
redis_sku                  = "Standard"
redis_capacity             = 1
log_retention_days         = 90
alerts_enabled             = true
