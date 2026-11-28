# Academorix video analysis worker: the AWS Batch GPU image (ADR 0041, ADR 0045).
#
# SUPERSEDED (history): ADR 0073 replaced AWS Batch. Video is stored in Qatar (Doha) and processed on
# the Cloud Run jobs: the Doha CPU job, or, with the owner's assessments, the EU GPU job built from
# Dockerfile.gpu. This file is kept only until a later step removes the AWS Batch seam.
#
#   docker build --target runtime -t academorix-video-worker .   # the GPU image (never on a laptop)
#   docker build --target test .                                  # cheap CPU check, no GPU stack
#
# The AWS CI that built `runtime` for ECR was retired on 27 Nov 2026 (Vision runs on GCP); it is never
# built on a developer laptop (the CUDA layers are several GB). Rules:
# - No weights in the image. They are fetched from the private weights bucket at job start and
#   checked against WEIGHTS_SHA256 (ADR 0042 rule 3).
# - No secret and no credential in the image or its environment. The job role reads the weights
#   bucket only; video and results move through presigned URLs the Encore service hands out.
# - Base images are pinned by digest. Runs as an unprivileged user.

# ---- build: a virtualenv with the pinned GPU dependencies --------------------------------------
# CUDA 13.2 runtime on Ubuntu 24.04 (torch 2.15.0's PyPI wheels carry CUDA 13.2).
FROM nvidia/cuda:13.2.1-runtime-ubuntu24.04@sha256:4c17c2e7474ca1d470428b25e87e95756f51e7da3b663859894a03bc5a7ebdae AS build

ENV PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3.12 python3.12-venv \
 && rm -rf /var/lib/apt/lists/*

RUN python3.12 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

WORKDIR /src
# Dependencies first (their layer is reused while only the worker's code changes).
COPY requirements-gpu.txt ./
RUN pip install --no-compile -r requirements-gpu.txt
COPY pyproject.toml ./
COPY worker ./worker
RUN pip install --no-compile --no-deps .

# ---- runtime: the image AWS Batch runs ----------------------------------------------------------
FROM nvidia/cuda:13.2.1-runtime-ubuntu24.04@sha256:4c17c2e7474ca1d470428b25e87e95756f51e7da3b663859894a03bc5a7ebdae AS runtime

LABEL org.opencontainers.image.title="academorix-video-worker" \
      org.opencontainers.image.description="Academorix video analysis worker (AWS Batch, ADR 0045)" \
      org.opencontainers.image.licenses="Proprietary"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    WORK_ROOT=/work \
    NVIDIA_DRIVER_CAPABILITIES=compute,utility,video

# ffmpeg decodes the video into temporary frames (Ubuntu's build; the binary runs as a separate
# process on our own servers and is never distributed). Check its licence flags before a release.
# tini is PID 1: it hands Batch's SIGTERM to the worker, whose handler deletes the temporary video
# and frames before the SIGKILL (worker/batch.py). Without an init, PID 1 ignores SIGTERM.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3.12 ffmpeg ca-certificates tini \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home-dir /nonexistent --shell /usr/sbin/nologin worker \
 && mkdir -p /work \
 && chown worker /work \
 && chmod 700 /work

COPY --from=build /opt/venv /opt/venv

USER 10001
WORKDIR /work

# Light on purpose (ffmpeg present, temp dir writable): the GPU check is `--self-check --gpu`.
HEALTHCHECK --interval=5m --timeout=20s --start-period=1m --retries=2 \
  CMD ["academorix-video-batch", "--self-check"]

ENTRYPOINT ["/usr/bin/tini", "--", "academorix-video-batch"]

# ---- test: the worker's unit tests on a small CPU image (no torch, no CUDA) ---------------------
FROM python:3.12-slim-bookworm@sha256:935c3c5b12357a7e10caa9c1e6ca5692344d97cf229832ef584be2cec9fc03df AS test

ENV PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /src
RUN pip install numpy==2.3.5 pydantic==2.14.3 pytest==8.4.2
COPY pyproject.toml ./
COPY worker ./worker
COPY tests ./tests
# The schema test reads the shared fixture from the domain package; CI runs pytest from the repo.
RUN python -I -m pytest -p no:cacheprovider tests/test_batch.py
