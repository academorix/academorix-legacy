# Academorix file contract:
# Purpose: the production-selfhost cron scheduler image (ACA-3137 part B, CRONS-PROD.md §4): supercronic runs the generated crontab and calls the cron gateway on the private Docker network.
# Boundary: no key, URL or other value is baked in; the gateway key and heartbeat URL are curl config files on the host's tmpfs, mounted read-only at /run/cron at run time.
# Runtime: docker (built per release as <repo>:scheduler-<sha>, RUNBOOK-PROD.md §4)
# Governing contract: infra/selfhost/CRONS-PROD.md
#
#   docker build -t <repo>:scheduler-<sha> infra/selfhost/scheduler
#
# Pins: alpine by version and index digest; supercronic by version and the SHA1SUM its release
# publishes (v0.2.51, 21 Oct 2026). Bump both together, never to a release younger than two weeks.
FROM alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf

ARG SUPERCRONIC_URL=https://github.com/aptible/supercronic/releases/download/v0.2.51/supercronic-linux-amd64
ARG SUPERCRONIC_SHA1SUM=1692066e350a88ff4d7d6474fe3c7a6c41ec5e89

RUN apk add --no-cache ca-certificates curl flock tzdata \
  && wget -q -O /usr/local/bin/supercronic "$SUPERCRONIC_URL" \
  && echo "${SUPERCRONIC_SHA1SUM}  /usr/local/bin/supercronic" | sha1sum -c - \
  && chmod 0755 /usr/local/bin/supercronic

COPY --chmod=0755 cron-call cron-heartbeat /usr/local/bin/
COPY --chmod=0444 crontab /etc/academorix/crontab

ENV TZ=UTC
USER 65532:65532
# -passthrough-logs: each job's stderr (curl's one-line error, never a body) goes to the container log.
# -json: supercronic's own lines (job start, "error running command", missed runs) are JSON with a `level`,
# so a failed job matches the Better Stack log filter (src/monitor-stack.ts FORWARDED_LEVELS).
ENTRYPOINT ["/usr/local/bin/supercronic", "-json", "-passthrough-logs", "/etc/academorix/crontab"]
