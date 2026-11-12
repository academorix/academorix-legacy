# Academorix video analysis worker (phase 5a, ADR 0041). Built for AWS Batch on g6 GPUs in
# me-central-1 once the video DPIA and the detector licence (ADR 0042) are signed off. Not built in
# CI. The image carries no weights: they are fetched by hash from private storage at job start
# (ADR 0042 rule 3), and no secret is ever baked in.
FROM nvidia/cuda:12.6.3-cudnn-runtime-ubuntu24.04

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# Python 3.12 and an LGPL ffmpeg build (no GPL-only codecs; check the build flags before release).
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3.12 python3.12-venv ffmpeg \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/worker
RUN python3.12 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY pyproject.toml ./
COPY worker ./worker
RUN pip install .

# Runs as an unprivileged user; frames go to a temporary directory deleted when the job ends.
RUN useradd --system --uid 10001 worker
USER worker

ENTRYPOINT ["academorix-video-worker"]
