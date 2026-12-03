#!/bin/sh
# One-shot MinIO setup for the self-hosted staging stack (ACA-3137), run by the compose minio-init service.
# Creates every bucket in buckets.tsv ("<name>\t<public|private>"), the app's own access key with readwrite
# on those buckets only, and anonymous read on the public ones. Idempotent. The root credentials come in
# MC_HOST_local; nothing is printed but bucket names.
set -eu
: "${OBJECT_STORAGE_ACCESS_KEY_ID:?}" "${OBJECT_STORAGE_SECRET_ACCESS_KEY:?}"
LIST=/init/buckets.tsv
POLICY=/tmp/academorix-app-policy.json

resources=""
while IFS="$(printf '\t')" read -r name vis; do
  [ -n "$name" ] || continue
  mc mb --ignore-existing "local/$name"
  if [ "$vis" = "public" ]; then mc anonymous set download "local/$name"; else mc anonymous set none "local/$name"; fi
  resources="$resources\"arn:aws:s3:::$name\",\"arn:aws:s3:::$name/*\","
done <"$LIST"

printf '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:*"],"Resource":[%s]}]}\n' \
  "${resources%,}" >"$POLICY"
mc admin policy create local academorix-app "$POLICY"
if ! mc admin user info local "$OBJECT_STORAGE_ACCESS_KEY_ID" >/dev/null 2>&1; then
  mc admin user add local "$OBJECT_STORAGE_ACCESS_KEY_ID" "$OBJECT_STORAGE_SECRET_ACCESS_KEY" >/dev/null
fi
mc admin policy attach local academorix-app --user "$OBJECT_STORAGE_ACCESS_KEY_ID" >/dev/null 2>&1 || true
echo "minio-init: buckets ready: $(cut -f1 "$LIST" | tr '\n' ' ')"
