output "registry_login_server" { value = azurerm_container_registry.main.login_server }
output "registry_id" { value = azurerm_container_registry.main.id }
output "app_names" { value = { for k, a in azurerm_linux_web_app.main : k => a.name } }
output "default_hostnames" { value = { for k, a in azurerm_linux_web_app.main : k => a.default_hostname } }
