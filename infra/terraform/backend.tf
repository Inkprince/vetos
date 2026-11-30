# Remote state in Azure Storage. Values are passed at init, one state file per environment:
#   terraform init -backend-config="resource_group_name=vetos-tfstate" \
#     -backend-config="storage_account_name=vetostfstate" -backend-config="key=staging.tfstate"
terraform {
  backend "azurerm" {
    container_name   = "tfstate"
    use_azuread_auth = true
  }
}
