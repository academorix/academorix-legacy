#!/usr/bin/env bash
# Ordered, guarded Sanity import for the `production` dataset (REMAINING-TASKS 5.1 / 18.12).
#
#   cd apps/studio
#   npx sanity login                       # or export SANITY_AUTH_TOKEN in your shell (never in a file)
#   scripts/import-production.sh           # interactive: asks before every step that writes
#   scripts/import-production.sh --dry-run # prints the plan and runs only the offline checks
#   ASSUME_YES=1 scripts/import-production.sh   # no prompts (CI / a supervised run)
#
# Order is fixed, because the later steps assume the earlier ones:
#   0. seed (validates, writes seed/*.ndjson)           offline
#   1. backup export, verified non-empty               read-only on the dataset
#   2. migration translation-metadata-language-field   dry run, then --no-dry-run
#   3. landing.ndjson           --missing
#   4. landing-en-replace.ndjson --replace              overwrites live docs (and Studio edits)
#   5. landing-ar-full.ndjson   --replace               overwrites live docs (and Studio edits)
#   6. library.ndjson           --missing
#   7. case-studies-drafts.ndjson --missing             unpublished `drafts.` docs, never publish as-is
#   8. delete the stale ids the seed prints
#   9. print the human follow-ups (webhook filter, template upload, tokens)
#
# `--replace` is refused until the backup of step 1 exists in this run. The script never prints,
# reads or stores a token: the Sanity CLI uses its login session or SANITY_AUTH_TOKEN itself.
set -euo pipefail

cd "$(dirname "$0")/.."

DATASET="${SANITY_DATASET:-production}"
STAMP="$(date +%Y-%m-%d-%H%M%S)"
BACKUP="${BACKUP_FILE:-backup-${DATASET}-${STAMP}.tar.gz}"
DRY_RUN=0
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=1
BACKUP_OK=0

say() { printf '\n==> %s\n' "$*"; }

confirm() {
  [[ "${ASSUME_YES:-0}" == "1" || "$DRY_RUN" == "1" ]] && return 0
  local answer
  read -r -p "$1 [y/N] " answer
  [[ "$answer" == "y" || "$answer" == "Y" ]]
}

# Run a writing command (prints it; skipped in --dry-run).
run() {
  printf '    $ %s\n' "$*"
  if [[ "$DRY_RUN" == "1" ]]; then return 0; fi
  "$@"
}

import_step() {
  local file="$1" mode="$2" note="$3"
  say "Import ${file} (${mode}) — ${note}"
  [[ -s "seed/${file}" ]] || { echo "seed/${file} is missing or empty: run step 0 first." >&2; exit 1; }
  if [[ "$mode" == "--replace" && "$BACKUP_OK" != "1" && "$DRY_RUN" != "1" ]]; then
    echo "Refusing --replace: no verified backup from step 1 in this run." >&2
    exit 1
  fi
  confirm "Import seed/${file} into '${DATASET}' with ${mode}?" || { echo "Stopped before ${file}."; exit 1; }
  run npx sanity dataset import "seed/${file}" "$DATASET" "$mode"
}

say "Step 0 — seed: validate and write seed/*.ndjson (offline)"
SEED_LOG="$(mktemp)"
trap 'rm -f "$SEED_LOG"' EXIT
pnpm seed | tee "$SEED_LOG"
STALE_IDS="$(sed -n 's/^After importing, delete the stale documents: npx sanity documents delete //p' "$SEED_LOG")"

say "Step 1 — backup export to ${BACKUP}"
confirm "Export '${DATASET}' to ${BACKUP}?" || { echo "Stopped before the backup."; exit 1; }
run npx sanity dataset export "$DATASET" "$BACKUP"
if [[ "$DRY_RUN" != "1" ]]; then
  [[ -s "$BACKUP" ]] || { echo "Backup ${BACKUP} is missing or empty. Nothing was imported." >&2; exit 1; }
  tar -tzf "$BACKUP" >/dev/null || { echo "Backup ${BACKUP} is not a readable archive." >&2; exit 1; }
  BACKUP_OK=1
  echo "    backup verified: ${BACKUP} ($(du -h "$BACKUP" | cut -f1))"
fi

say "Step 2 — migration translation-metadata-language-field (dry run first; a re-run is a no-op)"
if [[ "$DRY_RUN" == "1" ]]; then
  run npx sanity migration run translation-metadata-language-field --dataset "$DATASET"
else
  npx sanity migration run translation-metadata-language-field --dataset "$DATASET"
  confirm "Apply the migration for real?" || { echo "Stopped before applying the migration."; exit 1; }
  run npx sanity migration run translation-metadata-language-field --dataset "$DATASET" --no-dry-run
fi

import_step landing.ndjson --missing "creates the English documents that do not exist yet"
import_step landing-en-replace.ndjson --replace "English documents changed since the first import"
import_step landing-ar-full.ndjson --replace "Arabic draft of every document + translation.metadata (page-pricing AR)"
import_step library.ndjson --missing "resource library, EN + AR"
import_step case-studies-drafts.ndjson --missing "3 illustrative case-study drafts (unpublished)"

say "Step 8 — delete stale ids (superseded documents; an import never deletes)"
if [[ -n "$STALE_IDS" ]]; then
  echo "    ${STALE_IDS}"
  if confirm "Delete these documents from '${DATASET}'? (ids that do not exist are skipped)"; then
    for id in $STALE_IDS; do
      run npx sanity documents delete "$id" --dataset "$DATASET" || echo "    skipped ${id} (not present)"
    done
  fi
fi

say "Done. Still to do by a person (see apps/studio/README.md and REMAINING-TASKS 18.12):"
cat <<'EOF'
  - Add post, caseStudy, template, webinar, changelogEntry, helpArticle to the revalidate webhook filter
    (sanity.io/manage → API → Webhooks).
  - Upload the template files:  npx sanity exec scripts/upload-templates.ts --with-user-token -- <dir>
  - Verify https://academorix.com/pricing and /ar/pricing show the 15-day trial and AED 249 / 449 / 799 / 2,500+.
  - Revoke the two old tokens and set the Worker secrets (row 5.2).
  - Never publish the case-study drafts as they are (they are illustrative).
EOF
