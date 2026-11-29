# infra/bootstrap/gcp

`bootstrap.sh` is the owner's one-time set-up of a GCP app project (state bucket, Workload Identity pool, registries). Run by the owner; never by CI. `--dry-run` prints what it would do.
