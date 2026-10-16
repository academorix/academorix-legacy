# Figentra file contract:
# Purpose: the academorix staging root: hand this environment, the export artifact and the product
#          config to the platform's shared body. Nothing else belongs here; a change for every root goes in its stacks/_product.
# Scope: terraform/stacks/academorix/staging
# Owner: release-operations
# Secrets: forbidden

module "product" {
  source = "git::https://github.com/figentra/enterprise-ci-cd.git//terraform/stacks/_product?ref=9d4f8f095ceb6d528ce8b06c83cd1593a15ff547"

  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }

  product     = "academorix"
  environment = "staging"
  export      = jsondecode(file(var.export_file))
  config      = var.config
}
