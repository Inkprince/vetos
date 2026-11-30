# Azure infrastructure

Everything VetOS needs, in one region (Australia East) with geo-redundant backups. Environments differ only by their
`.tfvars` file.

| Module       | Creates                                                                              |
| ------------ | ------------------------------------------------------------------------------------ |
| `networking` | Virtual network, subnets, security groups, private DNS                               |
| `identity`   | The user-assigned managed identity every container runs as                           |
| `database`   | PostgreSQL 16 Flexible Server with PgBouncer, Redis                                  |
| `storage`    | Blob Storage with quarantine and clean containers, no account keys                   |
| `keyvault`   | Key Vault, generated and third-party secrets                                         |
| `compute`    | Container Registry, App Service plans and apps with a `next` slot, autoscale, ClamAV |
| `monitoring` | Log Analytics, Application Insights, alert rules                                     |

## First time

```sh
az group create -n vetos-tfstate -l australiaeast
az storage account create -n <state account> -g vetos-tfstate --allow-blob-public-access false
az storage container create -n tfstate --account-name <state account> --auth-mode login

terraform init -backend-config="resource_group_name=vetos-tfstate" \
  -backend-config="storage_account_name=<state account>" -backend-config="key=staging.tfstate"
export TF_VAR_external_secrets='{"sendgrid-api-key":"…","stripe-secret-key":"…"}'
export TF_VAR_deployer_ips="[\"$(curl -s https://api.ipify.org)\"]"
terraform apply -var-file=environments/staging.tfvars
```

Then point each custom domain's CNAME at `default_hostnames` and apply again to bind certificates (set the `*_url` variables to the
`azurewebsites.net` names for a first run without domains).

## New environment

Copy a `.tfvars` file, change the values, use a new state key, apply.

## GitHub

Each GitHub environment needs, from `terraform output`:

| Kind      | Names                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Secrets   | `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` (federated credential, no password), `EXTERNAL_SECRETS_JSON`, `PAGERDUTY_WEBHOOK_URL`                 |
| Variables | `ACR_NAME`, `STAGING_ACR_NAME`, `APP_IDENTITY_ID`, `APP_IDENTITY_CLIENT_ID`, `JOBS_SUBNET_ID`, `KEY_VAULT_URI`, `TFSTATE_RESOURCE_GROUP`, `TFSTATE_STORAGE_ACCOUNT` |

Give `production` required reviewers: that is the approval gate.

## Status

`terraform validate` passes against azurerm 4. It has not been applied to a subscription.
