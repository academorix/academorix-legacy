# Figentra file contract:
# Purpose: the non-secret inputs of the platform's `terraform/bootstrap` root for the academorix AWS account — a
#          var-file this repository owns so that the one fact only academorix knows (its repository name) is not a
#          platform default. Applied by the owner from the PLATFORM checkout, never by CI.
# Scope: terraform/bootstrap (academorix account)
# Owner: release-operations
# Secrets: forbidden — every value is a name or a region; the break-glass role is an ARN pattern, not a credential.
#
# Usage, from a clean platform checkout on the ref this repository pins (see terraform/README.md), through the
# break-glass path of the platform's docs/runbooks/break-glass.md and docs/runbooks/terraform-bootstrap.md:
#
#   terraform -chdir=terraform/bootstrap plan -out=bootstrap.tfplan \
#     -var-file=<path to this checkout>/terraform/bootstrap/academorix.tfvars \
#     -var 'break_glass_principal_arns=["<the break-glass role ARN pattern for the academorix account>"]'
#
# The OIDC trust policies are built from github_org and github_repo, so the subject that may assume the plan and
# apply roles becomes `repo:figentra/academorix:environment:<env>` (docs/adr/0011-infra-roots-in-repo.md). The
# platform default is its own repository: an account bootstrapped with the default will refuse this repository's
# workflows. Re-apply bootstrap with github_repo = "academorix" BEFORE the first apply of any root here.

product     = "academorix"
github_org  = "figentra"
github_repo = "academorix"

# AWS region of the account's buckets, keys and every environment. me-central-1 is the platform default and an
# opt-in region the owner enables in the account first. Residency policy: policy.yaml `residency.allowed_regions`.
region = "me-central-1"

# Team alias written to the mandatory `owner` tag; never a person.
# owner = "platform"

# REQUIRED, deliberately not set here: pass it with -var on the command line (see Usage). The IAM role ARN (patterns
# allowed) of the break-glass role the owner assumes with a FIDO2 key, at least one; an IAM user is not accepted.
# break_glass_principal_arns = [ ... ]

# Set on the second apply, once the organization root has produced the central log archive bucket.
# archive_bucket_name = "<bootstrap/_org output log_archive_bucket>"
# notification_emails = ["<team mailbox>"]
