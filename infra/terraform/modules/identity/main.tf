# One identity for every container. Its rights are granted next to the resource they apply to:
# Blob data in modules/storage, secrets in modules/keyvault, image pulls in modules/compute.
resource "azurerm_user_assigned_identity" "app" {
  name                = "${var.name}-app"
  resource_group_name = var.resource_group_name
  location            = var.location
  tags                = var.tags
}
