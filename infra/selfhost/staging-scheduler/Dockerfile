# The self-hosted staging cron scheduler (ACA-3137, CRONS.md "How the crons run"): supercronic runs the
# generated crontab (out/scheduler.crontab, mounted read-only) and each job calls the cron gateway,
# POST /internal/cron/<name>, on the compose network. No key, URL or table is baked in.
#
#   docker compose build scheduler      # docker-compose.yml builds it as academorix-selfhost-scheduler:local
#
# Pins: alpine by version and index digest; supercronic by version and the SHA1SUM its release publishes
# (v0.2.51), the same pins as the production-selfhost scheduler. Bump both together.
FROM alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf

ARG SUPERCRONIC_URL=https://github.com/aptible/supercronic/releases/download/v0.2.51/supercronic-linux-amd64
ARG SUPERCRONIC_SHA1SUM=1692066e350a88ff4d7d6474fe3c7a6c41ec5e89

RUN apk add --no-cache ca-certificates curl flock tzdata \
  && wget -q -O /usr/local/bin/supercronic "$SUPERCRONIC_URL" \
  && echo "${SUPERCRONIC_SHA1SUM}  /usr/local/bin/supercronic" | sha1sum -c - \
  && chmod 0755 /usr/local/bin/supercronic

COPY --chmod=0755 entrypoint.sh cron-call /usr/local/bin/

ENV TZ=UTC
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
