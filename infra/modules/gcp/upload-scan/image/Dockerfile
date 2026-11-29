# academorix-scan (ACA-2103 piece 2): clamd + freshclam + a small Node HTTP front, one container.
# Base images are pinned by DIGEST. CI builds this on a GitHub-hosted runner and pushes it only to
# the target project's Artifact Registry (academorix-scan repository, same region as the files);
# Cloud Run never pulls from Docker Hub. To move the base: replace the digest (runbook §8).
#
# clamav/clamav:1.5.5 (Alpine 3.24, signatures bundled so a cold start has a database)
ARG CLAMAV_IMAGE=clamav/clamav:1.5.5@sha256:64e30c0bf976198024deb3dc6d5cfe2485fb969c0f73549ba0fdb364b9469614
# node:24.22.0-alpine3.24 (only the node binary is copied; libstdc++ / libgcc come with the base)
ARG NODE_IMAGE=node:24.22.0-alpine3.24@sha256:44fce696f38ba8c987c4db89954051000bbd05ffd8d8659ba15ed4a8602e937f

FROM ${NODE_IMAGE} AS node

FROM ${CLAMAV_IMAGE}
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY clamd.conf freshclam.conf /etc/clamav/
COPY lib.mjs server.mjs entrypoint.sh /app/
# Runs entirely as the image's unprivileged clamav user (uid 100); it owns the database directory.
USER 100:101
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
ENTRYPOINT ["/sbin/tini", "--", "/app/entrypoint.sh"]
