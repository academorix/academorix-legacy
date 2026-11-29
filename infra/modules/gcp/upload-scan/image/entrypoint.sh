#!/bin/sh
# academorix-scan: one container, three processes (run under tini, as the clamav user).
#   1. one signature update at start (best effort: a mirror outage or rate limit never blocks the
#      start; the front answers 503 while the loaded signatures are older than 24 h);
#   2. clamd on 127.0.0.1:3310;
#   3. freshclam as a daemon, 12 checks a day (every 2 h);
#   4. the HTTP front in the foreground (Cloud Run's PORT).
set -eu
freshclam --config-file=/etc/clamav/freshclam.conf --foreground --stdout --no-warnings \
  || echo "freshclam: start-up update failed; continuing with the signatures in the image"
clamd --config-file=/etc/clamav/clamd.conf &
freshclam --config-file=/etc/clamav/freshclam.conf --daemon --foreground --stdout &
exec node /app/server.mjs
