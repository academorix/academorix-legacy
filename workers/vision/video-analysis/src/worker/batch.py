"""Entrypoint for one video analysis job: the Cloud Run jobs (ADR 0073 and its EU GPU addendum) or AWS Batch (ADR 0045).

    academorix-video-batch            # run the job named by the environment
    academorix-video-batch --self-check [--gpu]

The same signed protocol serves both runners. ``VIDEO_RUNNER`` names which one started the
container: ``cloudrun`` (the CPU job in GCP me-central1, image ``Dockerfile.cpu``; the service runs
the job with per-execution overrides and Cloud Run's own execution view decides the attempt) or
``batch`` (the superseded GPU path, image ``Dockerfile``), or ``cloudrun-gpu`` (the GPU job in
europe-west4, the EU, or its US fallback in us-central1; image ``Dockerfile.gpu``; ADR 0073 addendum,
storage stays in Doha). ``WEIGHTS_STORE`` says where the weights
are: ``gcs`` (the Doha models bucket, read with the job's own service account from the metadata
server; no key) or ``s3`` (the GPU region's bucket). A Cloud Run job reads its weights from GCS only.

The container gets no bucket credentials and no academy data in its environment. It knows only its
job id, its academy's public id, the Encore callback URL and the job's enrol token (derived by the
Encore service from ``VideoWorkerCallbackSecret``). The environment is visible to anyone who can
describe the Batch job, so the token signs ``start`` only, and the service accepts ``start`` once per
Batch attempt; ``start`` answers this attempt's own key, which signs every later call and lives only
in this process's memory. The flow:

1. ``start`` (signed with the enrol token): the Encore service answers the attempt key, the job spec
   and short-lived signed GET URLs for the video's parts (in the Doha store; 15 minutes, V4).
2. Fetch the model weights from the private weights bucket in the GPU region (job role, read only)
   and check their sha256 against ``WEIGHTS_SHA256``. A mismatch stops the job before any video is
   read (ADR 0042 rule 3). Then the parts are streamed into one temporary file.
3. The analysis runs as ``python -I -m worker.main --job … --out …`` (the worker's own CLI).
4. ``outputs``: presigned PUT URLs for the result; the result is uploaded.
5. ``complete``: success with the measured GPU seconds, or failure with a stable error code.

No link lives longer than 15 minutes (V4). When the links of a step are about to expire (within
``REFRESH_MARGIN_S`` of the ``expiresAt`` they came with) the worker asks again before the next
transfer: ``input`` (signed with the attempt key) for fresh read links of the same parts, ``outputs``
for the files still to go. A transfer that failed (an expired link) is retried once with fresh links,
the part rewritten from its start. Refreshed links pass the same checks as the first ones.

Shutdown (V4): after SIGTERM the process is gone within ``STOP_BUDGET_S`` (10 s), bounded: the
analysis processes get SIGTERM and ``CHILD_GRACE_S`` in all, then SIGKILL; the cleanup runs; and a
timer ends the process (``os._exit``) at ``HARD_EXIT_S`` if anything still hangs. The in-memory
scratch volume ends with the instance whatever happens.
Kinds (ADR 0073 decision 13): ``start`` also answers the job's ``kind``, from the service's own row.
``match`` and ``trial_analysis`` run the analysis above. ``skills`` scores the clip with
``worker.skills.run`` (no detector weights; its pose engine answers ``engine_not_configured`` until
its weights are on the image). ``highlights`` and ``trial_clips`` re-run the analysis that made the
stored tracks with ``--boxes-out`` to find every person's box, refuse with ``tracks_mismatch`` when
the re-run's tracks are not the ones the service sent (``expectTracks``), then cut and blur with
``worker.highlights_main`` and upload one MP4 per clip and reel the cut names, beside the result.
``blur`` (the Doha CPU job only, ADR 0073 phase B) is the face-blur pass a GPU job waits on:
``worker.blur_main`` blurs every person's head area in the original and drops the audio; the copy
(``blurred.mp4``) and its result go up through the API's signed PUTs, and a spec of a version or
parameters this worker doesn't know stops with ``blur_version_unknown`` before the video is read.
``tracking`` (the Doha CPU job only, ADR 0080) reads no video and no weights: its one input is the
match's tracking file (Parquet), never a ``raw/`` object; ``worker.tracking_main`` recomputes the
numbers from it with DuckDB, or (``op: rewrite``) writes ``tracking.parquet`` without the tracks the
spec drops, beside the result. A match whose spec says ``trackingStore`` also uploads the tracking
file its analysis wrote (``tracking.parquet``) beside the result.

6. The temporary directory (video, frames, spec, result) is deleted whatever happened, also when
   AWS Batch stops the container (an attempt timeout, a TerminateJob, a spot reclaim): the image
   runs under tini, which hands SIGTERM to this process, and the handler stops the analysis and
   exits through the same cleanup before Batch's SIGKILL (30 s later). Nothing is kept on the
   instance, and nothing about the video is logged: log lines name a step and a code,
   never a URL, a spec field or a number from the result.

Signed-URL mode (``VIDEO_SOURCE=signed-url``, the GPU job; required for ``cloudrun-gpu``): the job's
own identity can read no video. ``start`` answers ONE short-lived V4 signed URL (15 minutes) of the
face-blurred copy in the Doha bucket's ``derived/`` prefix (made first by the Doha blur job), minted by
the API per attempt; the worker refuses anything else (several parts, plain http, another host, a
path with no ``derived`` segment, so never the original in ``raw/``). Everything the job writes lives under
``VIDEO_SCRATCH_DIR`` (``/scratch``, an in-memory ``emptyDir``: RAM, never a disk): the work
directory, and ``TMPDIR`` for the analysis processes (frames). Only ``result.json`` (and a clip job's
named MP4s) leave it, through the API's create-only signed PUT URLs to Doha's ``derived/`` prefix
(sending the headers the API signed), never to a ``raw/`` path. When the
job ends, success or failure (also on SIGTERM), every entry under ``VIDEO_SCRATCH_DIR`` is deleted in
the same ``finally``; the volume itself ends with the instance. ``VIDEO_SCRATCH_DIR`` must be a mounted
volume (``os.path.ismount``), not a plain directory of the image's disk: without the mount the job
stops before ``start``, so no URL is asked for and nothing is read.

The Doha CPU job (parts mode) honours ``VIDEO_SCRATCH_DIR`` too when it is set (its in-memory volume,
ADR 0073 phase B): the work directory, frames and the blur pass's copy live there, the same mount check
applies, and every entry is deleted in the same ``finally``.

Every call is signed: ``X-Video-Signature`` = hex HMAC-SHA256(key, ``<ts>\\n<nonce>\\n<sha256
of the body>``). The service refuses a stale timestamp (5 minutes) and a nonce it has seen, so a
call can't be replayed; a retry re-signs with a fresh nonce.
"""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Callable, Optional

from .detectors.backends import BACKEND_ENV, THREADS_ENV, BackendRefused, configured_backend, cpu_threads
from .detectors.weights import (
    DEFAULT_WEIGHTS_KEY,
    WEIGHTS_KEY_ENV,
    UnknownWeights,
    WeightsNotShipped,
    weights_record,
)

CHUNK = 1024 * 1024
MAX_GPU_SECONDS = 86_400
RUNNERS = ("batch", "cloudrun", "cloudrun-gpu")
WEIGHTS_STORES = ("s3", "gcs")
#: Where the video comes from: the presigned parts (the CPU job, AWS Batch) or ONE signed URL into the
#: in-memory scratch volume (the GPU job, ADR 0073 addendum).
SOURCES = ("parts", "signed-url")
#: The only host a signed-url input may come from: Cloud Storage (the Doha video bucket).
SIGNED_URL_HOST = "storage.googleapis.com"
#: A GCS bucket name (lowercase letters, digits, dashes, underscores, dots; 3-63 characters).
GCS_BUCKET = re.compile(r"[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]")
METADATA_TOKEN = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token"
#: Error codes the service accepts (anything else is reported as worker_failed).
ERROR_CODES = (
    "weights_unavailable",
    "weights_mismatch",
    "input_unavailable",
    "input_size_mismatch",
    "worker_failed",
    "result_invalid",
    "upload_failed",
    "tracks_mismatch",
    "engine_not_configured",
    "blur_version_unknown",
    "tracking_file_refused",
)
#: What a job can be (the service's ``video_jobs.kind``; kind-jobs-rules.ts).
KINDS = ("match", "highlights", "skills", "trial_analysis", "trial_clips", "blur", "tracking")
#: The face-blur pass runs on the Doha CPU job only: it is what makes the GPU job's input.
BLUR_RUNNERS = ("cloudrun",)
#: The tracking job (recompute, rewrite) runs on the Doha CPU job only: the data never leaves Doha.
TRACKING_RUNNERS = ("cloudrun",)
#: The tracking file a match writes beside its result, and a rewrite writes anew (ADR 0080).
TRACKING_NAME = "tracking.parquet"
TRACKING_CONTENT_TYPE = "application/vnd.apache.parquet"
#: ``worker.tracking_main`` exits 3 when the spec is refused and 4 when the file is not a tracking file.
TRACKING_SPEC_REFUSED = 3
TRACKING_FILE_REFUSED = 4
#: ``worker.blur_main`` exits 3 when the blur spec is refused.
BLUR_SPEC_REFUSED = 3
#: The only header an output URL's answer may ask the worker to send (create-only), and its value.
SIGNED_UPLOAD_HEADERS = {"x-goog-if-generation-match": "0"}
CLIP_KINDS = ("highlights", "trial_clips")
#: How far (metres) a re-run track's average position may sit from the stored one.
TRACK_TOLERANCE_M = 0.5
#: ``worker.skills.run`` exits 2 when its pose source is not configured.
SKILLS_NOT_CONFIGURED = 2
#: Ask for fresh links when the current ones expire within this many seconds (V4).
REFRESH_MARGIN_S = 60.0
#: Upload answers that mean the signed link was refused (expired): retried once with a fresh link.
LINK_REFUSED = (400, 401, 403)
#: After SIGTERM the process is gone within this many seconds, whatever hangs (V4).
STOP_BUDGET_S = 10.0
#: How long, in all, the analysis processes get to stop after SIGTERM before SIGKILL.
CHILD_GRACE_S = 4.0
#: When the stop timer ends the process if the cleanup still hangs (inside the budget).
HARD_EXIT_S = 9.0


class JobError(Exception):
    """A failure with a stable code (reported to the service; never a stack or a URL)."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code if code in ERROR_CODES else "worker_failed"


@dataclass(frozen=True)
class Settings:
    """One job's settings, read from the container's environment (``Settings.from_env``)."""

    job_id: str
    tenant_id: str
    callback_url: str
    enrol_token_hex: str
    weights_bucket: str
    weights_key: str
    weights_sha256: str
    detector: str = "rf-detr"
    work_root: Optional[str] = None
    # The detector weights' register key (``detectors/weights.py``): the generic COCO weights unless
    # ``ACADEMORIX_DETECTOR_WEIGHTS`` names another shipped record (ADR 0073).
    detector_weights: str = DEFAULT_WEIGHTS_KEY
    # Which runner started this container, and where its weights are (module docstring).
    runner: str = "batch"
    weights_store: str = "s3"
    # Where the video comes from, and (signed-url) the in-memory volume everything is written to.
    source: str = "parts"
    scratch_dir: Optional[str] = None

    @staticmethod
    def from_env(env: dict[str, str]) -> "Settings":
        """Read and check the job's environment; any missing or refused value stops the job (``SystemExit``)
        before the service is called.
        """
        need = [
            "VIDEO_JOB_ID",
            "VIDEO_TENANT_ID",
            "VIDEO_CALLBACK_URL",
            "VIDEO_ENROL_TOKEN",
            "WEIGHTS_BUCKET",
            "WEIGHTS_KEY",
            "WEIGHTS_SHA256",
        ]
        missing = [k for k in need if not env.get(k)]
        if missing:
            raise SystemExit(f"missing environment: {', '.join(missing)}")
        if not env["VIDEO_CALLBACK_URL"].startswith("https://") and env.get("VIDEO_ALLOW_HTTP") != "1":
            raise SystemExit("VIDEO_CALLBACK_URL must be https")
        # Only shipped weights run in a cloud job: the football fine-tune is refused (ADR 0073).
        try:
            rec = weights_record(env.get(WEIGHTS_KEY_ENV))
        except (UnknownWeights, WeightsNotShipped) as e:
            raise SystemExit(str(e)) from None
        runner = env.get("VIDEO_RUNNER", "batch")
        if runner not in RUNNERS:
            raise SystemExit(f"VIDEO_RUNNER must be one of {', '.join(RUNNERS)}")
        store = env.get("WEIGHTS_STORE", "s3")
        if store not in WEIGHTS_STORES:
            raise SystemExit(f"WEIGHTS_STORE must be one of {', '.join(WEIGHTS_STORES)}")
        # The Cloud Run jobs never reach outside GCP for their weights.
        if runner in ("cloudrun", "cloudrun-gpu") and store != "gcs":
            raise SystemExit("a Cloud Run job reads its weights from GCS (WEIGHTS_STORE=gcs)")
        source = env.get("VIDEO_SOURCE", "parts")
        if source not in SOURCES:
            raise SystemExit(f"VIDEO_SOURCE must be one of {', '.join(SOURCES)}")
        # The GPU job runs outside Doha: it reads one signed URL into RAM, never the parts.
        if runner == "cloudrun-gpu" and source != "signed-url":
            raise SystemExit("the GPU job reads its video by signed URL (VIDEO_SOURCE=signed-url)")
        scratch = None
        # Signed-url mode always works in the in-memory volume; the Doha CPU job does when it has one.
        if source == "signed-url" or env.get("VIDEO_SCRATCH_DIR"):
            scratch = env.get("VIDEO_SCRATCH_DIR", "")
            if not is_scratch_path(scratch):
                raise SystemExit("VIDEO_SCRATCH_DIR must be an absolute directory below / (the in-memory volume)")
        if store == "gcs" and not GCS_BUCKET.fullmatch(env["WEIGHTS_BUCKET"]):
            raise SystemExit("WEIGHTS_BUCKET is not a GCS bucket name")
        # An unknown detector backend stops the job here, before the service is called.
        try:
            configured_backend(env)
            cpu_threads(env)
        except BackendRefused as e:
            raise SystemExit(str(e)) from None
        return Settings(
            job_id=env["VIDEO_JOB_ID"],
            tenant_id=env["VIDEO_TENANT_ID"],
            callback_url=env["VIDEO_CALLBACK_URL"],
            enrol_token_hex=env["VIDEO_ENROL_TOKEN"],
            weights_bucket=env["WEIGHTS_BUCKET"],
            weights_key=env["WEIGHTS_KEY"],
            weights_sha256=env["WEIGHTS_SHA256"].lower(),
            detector=env.get("WORKER_DETECTOR", "rf-detr"),
            # Signed-url: the work directory is inside the in-memory volume, whatever WORK_ROOT says.
            work_root=scratch if scratch else (env.get("WORK_ROOT") or None),
            detector_weights=rec.key,
            runner=runner,
            weights_store=store,
            source=source,
            scratch_dir=scratch,
        )


def is_scratch_path(path: str) -> bool:
    """An absolute, normalised directory path that is not ``/`` itself (the scratch volume's mount)."""
    return bool(path) and path.startswith("/") and path != "/" and os.path.normpath(path) == path


def within(root: str, path: str) -> bool:
    """True when ``path`` is ``root`` or below it (symlinks resolved)."""
    root_real = os.path.realpath(root)
    real = os.path.realpath(path)
    return real == root_real or real.startswith(root_real + os.sep)


def is_scratch_volume(path: Optional[str]) -> bool:
    """The scratch path is its own mounted volume (the in-memory ``emptyDir``), not a link and not a
    plain directory on the image's disk, where a transient copy of the video must never land."""
    return bool(path) and os.path.isdir(path) and not os.path.islink(path) and os.path.ismount(path)


def clear_scratch(scratch: Optional[str]) -> None:
    """Delete every entry under the scratch volume (never the mount itself, never through a link).

    Called in ``run``'s ``finally`` in signed-url mode, success or failure: the transient copy of the
    video, its frames, the spec and the result are gone before the process exits."""
    if not scratch or not os.path.isdir(scratch) or os.path.islink(scratch):
        return
    for entry in os.scandir(scratch):
        try:
            if entry.is_dir(follow_symlinks=False):
                shutil.rmtree(entry.path, ignore_errors=True)
            else:
                os.unlink(entry.path)
        except OSError:
            pass


def signed_url_input(parts: list) -> list[dict]:
    """Signed-url mode: exactly one https URL on Cloud Storage, else ``input_unavailable``.

    The GPU job may read one object, through the URL the API minted for this attempt; several parts,
    plain http or another host mean something is wrong, and nothing is downloaded."""
    if len(parts) != 1 or not isinstance(parts[0], dict):
        raise JobError("input_unavailable")
    url = str(parts[0].get("url") or "")
    u = urllib.parse.urlsplit(url)
    if u.scheme != "https" or u.hostname != SIGNED_URL_HOST or u.username or u.port not in (None, 443):
        raise JobError("input_unavailable")
    return [{**parts[0], "partNumber": 1}]


def _segments(url: str) -> list[str]:
    path = urllib.parse.unquote(urllib.parse.urlsplit(url).path)
    return [seg for seg in path.split("/") if seg]


def is_raw_url(url: str) -> bool:
    """A URL whose object path has a ``raw`` segment: the stored video's prefix, never written."""
    return "raw" in _segments(url)


def is_derived_url(url: str) -> bool:
    """A URL of an object in the Doha bucket's ``derived/`` prefix (the blurred copy, job outputs):
    the bucket name, then ``derived``, and never a ``raw`` or ``..`` segment anywhere."""
    segs = _segments(url)
    return len(segs) >= 3 and segs[1] == "derived" and "raw" not in segs and ".." not in segs


def signed_upload_headers(target: dict, content_type: str) -> dict[str, str]:
    """The headers an output URL was signed with (the API's answer): only the create-only
    precondition, and a content type equal to the one sent. Anything else is ``upload_failed``."""
    raw = target.get("headers") or {}
    if not isinstance(raw, dict):
        raise JobError("upload_failed")
    out: dict[str, str] = {}
    for k, v in raw.items():
        name, value = str(k).lower(), str(v)
        if name == "content-type":
            if value != content_type:
                raise JobError("upload_failed")
        elif SIGNED_UPLOAD_HEADERS.get(name) == value:
            out[name] = value
        else:
            raise JobError("upload_failed")
    return out


def sign(key_hex: str, ts: str, nonce: str, body: bytes) -> str:
    """The request signature the service checks (``worker-auth.ts`` mirrors this)."""
    msg = f"{ts}\n{nonce}\n{hashlib.sha256(body).hexdigest()}".encode()
    return hmac.new(bytes.fromhex(key_hex), msg, hashlib.sha256).hexdigest()


def sha256_file(path: str) -> str:
    """The SHA-256 of a file, read in chunks (hex)."""
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(CHUNK), b""):
            h.update(chunk)
    return h.hexdigest()


# --- IO, replaceable in tests -------------------------------------------------------------------


def _http(method: str, url: str, body: Optional[bytes], headers: dict[str, str], timeout: float):
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    return urllib.request.urlopen(req, timeout=timeout)  # noqa: S310 (https enforced by Settings)


def default_post(url: str, body: bytes, headers: dict[str, str]) -> tuple[int, bytes]:
    """POST a signed callback body; returns the status and the answer body (HTTP errors included)."""
    try:
        with _http("POST", url, body, headers, 60) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def default_download(url: str, dest, expected_size: int) -> int:
    """Stream one presigned GET into an open file; returns the bytes written."""
    written = 0
    with _http("GET", url, None, {}, 300) as r:
        for chunk in iter(lambda: r.read(CHUNK), b""):
            dest.write(chunk)
            written += len(chunk)
            if written > expected_size:
                break
    return written


def default_upload(url: str, path: str, content_type: str, headers: Optional[dict[str, str]] = None) -> int:
    """PUT a file to a presigned URL as a stream; returns the HTTP status."""
    size = os.path.getsize(path)
    with open(path, "rb") as fh:
        req = urllib.request.Request(
            url,
            data=fh,
            method="PUT",
            headers={**(headers or {}), "Content-Type": content_type, "Content-Length": str(size)},
        )
        with urllib.request.urlopen(req, timeout=300) as r:  # noqa: S310
            return r.status


def default_fetch_weights(bucket: str, key: str, dest: str) -> None:
    """Download the detector weights from S3 (``WEIGHTS_STORE=s3``, the superseded AWS Batch path)."""
    import boto3  # only in the GPU image (requirements-gpu.txt)

    boto3.client("s3").download_file(bucket, key, dest)


def gcs_fetch_weights(bucket: str, key: str, dest: str, http=_http) -> None:
    """Download the weights from the Doha models bucket as the job's own service account.

    The access token comes from the metadata server (no key file, never logged or written); the
    object is streamed through the GCS JSON API. Any failure is one code (``weights_unavailable``)."""
    if not GCS_BUCKET.fullmatch(bucket) or not key or key.startswith("/"):
        raise ValueError("bad weights location")
    with http("GET", METADATA_TOKEN, None, {"Metadata-Flavor": "Google"}, 10) as r:
        token = json.loads(r.read().decode()).get("access_token")
    if not isinstance(token, str) or not token:
        raise ValueError("no access token")
    url = (
        f"https://storage.googleapis.com/storage/v1/b/{bucket}/o/"
        f"{urllib.parse.quote(key, safe='')}?alt=media"
    )
    with http("GET", url, None, {"Authorization": f"Bearer {token}"}, 300) as r, open(dest, "wb") as fh:
        for chunk in iter(lambda: r.read(CHUNK), b""):
            fh.write(chunk)


#: Analysis processes still running (the SIGTERM handler stops them before the cleanup).
_children: set[subprocess.Popen] = set()


#: The stop timer armed by the first SIGTERM (cancelled once ``run``'s cleanup is done).
_hard_exit: Optional[threading.Timer] = None
#: True while ``run``'s cleanup runs: a SIGTERM then lets it finish (the timer still bounds it).
_cleaning = False


def _stop_children(grace: float = CHILD_GRACE_S, monotonic: Callable[[], float] = time.monotonic) -> None:
    """SIGTERM to every analysis process, then SIGKILL to any still running once ``grace`` seconds
    have passed in all (not per process): bounded, however many there are."""
    end = monotonic() + grace
    for p in list(_children):
        if p.poll() is None:
            p.terminate()
    for p in list(_children):
        try:
            p.wait(timeout=max(0.0, end - monotonic()))
        except subprocess.TimeoutExpired:
            p.kill()
            try:
                p.wait(timeout=1.0)
            except subprocess.TimeoutExpired:
                pass  # SIGKILL can't be ignored; the instance ends it in any case
        _children.discard(p)


def _arm_hard_exit(code: int, after: float = HARD_EXIT_S) -> None:
    """End the process at ``after`` seconds unless ``run``'s cleanup finished first (it disarms)."""
    global _hard_exit
    if _hard_exit is None:
        _hard_exit = threading.Timer(after, os._exit, args=(code,))
        _hard_exit.daemon = True
        _hard_exit.start()


def _disarm_hard_exit() -> None:
    global _hard_exit
    if _hard_exit is not None:
        _hard_exit.cancel()
        _hard_exit = None


def _on_stop(signum, _frame) -> None:
    """SIGTERM / SIGINT: stop the analysis, then leave through ``run``'s cleanup (``finally``).

    Later signals are ignored, so a second SIGTERM can't interrupt the cleanup itself. The whole stop
    is bounded (``STOP_BUDGET_S``): the children get ``CHILD_GRACE_S`` in all, and a timer ends the
    process at ``HARD_EXIT_S`` if the cleanup hangs. Arriving during the cleanup, it lets it finish."""
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    _arm_hard_exit(128 + signum)
    _stop_children()
    if _cleaning:
        return
    raise SystemExit(128 + signum)


def install_stop_handlers() -> None:
    """Batch stops a container with SIGTERM, then SIGKILL ~30 s later: clean up in between."""
    signal.signal(signal.SIGTERM, _on_stop)
    signal.signal(signal.SIGINT, _on_stop)


def _worker_env(weights_path: Optional[str]) -> dict[str, str]:
    env = {
        "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
        "HOME": os.environ.get("HOME", "/tmp"),
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    if weights_path:
        env["ACADEMORIX_RFDETR_WEIGHTS"] = weights_path
    for k in ("CUDA_VISIBLE_DEVICES", "NVIDIA_VISIBLE_DEVICES", "TMPDIR", WEIGHTS_KEY_ENV, BACKEND_ENV, THREADS_ENV):
        if os.environ.get(k):
            env[k] = os.environ[k]
    return env


def _run_child(args: list[str], env: dict[str, str]) -> int:
    # The child's stdout carries nothing; its stderr may name a stage, never content.
    p = subprocess.Popen([sys.executable, "-I", "-m", *args], env=env, stdout=subprocess.DEVNULL)
    _children.add(p)
    try:
        return p.wait()
    finally:
        _children.discard(p)


def default_analyse_boxes(job_path: str, out_path: str, weights_path: str, boxes_path: str) -> int:
    """The analysis, also writing every person box it saw (a clip job's re-run)."""
    return _run_child(
        ["worker.main", "--job", job_path, "--out", out_path, "--boxes-out", boxes_path],
        _worker_env(weights_path),
    )


def default_cut(cut_path: str, video_path: str, boxes_path: str, out_dir: str, out_path: str) -> int:
    """The clip step: blurred MP4s per clip and reel into ``out_dir``, the result to ``out_path``."""
    return _run_child(
        [
            "worker.highlights_main",
            "--job",
            cut_path,
            "--video",
            video_path,
            "--boxes",
            boxes_path,
            "--out-dir",
            out_dir,
            "--out",
            out_path,
        ],
        _worker_env(None),
    )


def default_score(job_path: str, out_path: str) -> int:
    """A skills clip scored (exit 2: the pose source is not configured)."""
    return _run_child(["worker.skills.run", "--job", job_path, "--out", out_path], _worker_env(None))


def default_analyse(job_path: str, out_path: str, weights_path: str) -> int:
    """The analysis (a match, a trial day's session)."""
    return _run_child(["worker.main", "--job", job_path, "--out", out_path], _worker_env(weights_path))


def default_analyse_tracking(job_path: str, out_path: str, weights_path: str, tracking_path: str) -> int:
    """A match's analysis that also writes its tracking file (``trackingStore`` in the spec)."""
    return _run_child(
        ["worker.main", "--job", job_path, "--out", out_path, "--tracking-out", tracking_path],
        _worker_env(weights_path),
    )


def default_track(job_path: str, in_path: str, out_path: str, parquet_out: str) -> int:
    """A tracking job: recompute from the tracking file, or rewrite it (exit 3 / 4: refused)."""
    return _run_child(
        [
            "worker.tracking_main",
            "--job",
            job_path,
            "--in",
            in_path,
            "--out",
            out_path,
            "--parquet-out",
            parquet_out,
        ],
        _worker_env(None),
    )


def content_type_of(name: str) -> str:
    """How an output is uploaded: JSON for the result, Parquet for the tracking file, else MP4."""
    if name == "result.json":
        return "application/json"
    if name == TRACKING_NAME:
        return TRACKING_CONTENT_TYPE
    return "video/mp4"


def default_blur(spec_path: str, video_path: str, out_video: str, out_path: str, weights_path: str) -> int:
    """The face-blur pass (exit 3: the blur spec is refused)."""
    return _run_child(
        ["worker.blur_main", "--spec", spec_path, "--video", video_path, "--out-video", out_video, "--out", out_path],
        _worker_env(weights_path),
    )


@dataclass
class IO:
    """Every side effect the job has (network, subprocesses, clocks, log), replaceable in tests."""

    post: Callable[[str, bytes, dict[str, str]], tuple[int, bytes]] = default_post
    download: Callable[[str, Any, int], int] = default_download
    upload: Callable[..., int] = default_upload
    fetch_weights: Callable[[str, str, str], None] = default_fetch_weights
    analyse: Callable[[str, str, str], int] = default_analyse
    analyse_boxes: Callable[[str, str, str, str], int] = default_analyse_boxes
    cut: Callable[[str, str, str, str, str], int] = default_cut
    score: Callable[[str, str], int] = default_score
    blur: Callable[[str, str, str, str, str], int] = default_blur
    analyse_tracking: Callable[[str, str, str, str], int] = default_analyse_tracking
    track: Callable[[str, str, str, str], int] = default_track
    clock: Callable[[], float] = time.time
    monotonic: Callable[[], float] = time.monotonic
    sleep: Callable[[float], None] = time.sleep
    log: Callable[[str], None] = field(default=lambda m: print(m, file=sys.stderr, flush=True))


# --- the job ------------------------------------------------------------------------------------


class Callback:
    """Signed calls to the Encore worker endpoint; retries re-sign with a fresh nonce.

    ``start`` is signed with the enrol token and its answer carries this attempt's key; every later
    call is signed with that key (held in memory only, never logged or written)."""

    def __init__(self, s: Settings, io: IO, attempts: int = 5):
        self.s, self.io, self.attempts = s, io, attempts
        self.key_hex: Optional[str] = None

    def start(self) -> dict:
        """Call ``start`` (signed with the enrol token) and keep the attempt key it answers, in memory only."""
        started = self.call("start")
        key = started.pop("key", None)
        if not isinstance(key, str) or len(key) != 64:
            self.io.log("video-batch: start answered no attempt key")
            raise JobError("worker_failed")
        self.key_hex = key
        return started

    def call(self, action: str, **fields: Any) -> dict:
        """Send one signed action to the worker endpoint and return its JSON answer.

        Retries 5xx, 408, 429 and network errors with a fresh nonce and backoff; any other refusal, or no
        accepted ``start``, raises ``JobError("worker_failed")``.
        """
        payload = {"v": 1, "tenantId": self.s.tenant_id, "jobId": self.s.job_id, "action": action}
        payload.update(fields)
        body = json.dumps(payload, separators=(",", ":")).encode()
        key = self.s.enrol_token_hex if action == "start" else self.key_hex
        if key is None:
            raise JobError("worker_failed")  # no accepted start: nothing else can be signed
        last = 0
        for attempt in range(self.attempts):
            ts = str(int(self.io.clock()))
            nonce = secrets.token_hex(16)
            headers = {
                "Content-Type": "application/json",
                "X-Video-Timestamp": ts,
                "X-Video-Nonce": nonce,
                "X-Video-Signature": sign(key, ts, nonce, body),
            }
            try:
                status, raw = self.io.post(self.s.callback_url, body, headers)
            except OSError:
                status, raw = 0, b""
            last = status
            if 200 <= status < 300:
                return json.loads(raw.decode() or "{}")
            if 400 <= status < 500 and status not in (408, 429):
                break  # refused: retrying the same call can't help
            self.io.sleep(min(30.0, 2.0**attempt))
        self.io.log(f"video-batch: {action} refused (status {last})")
        raise JobError("worker_failed")


def _fetch_weights(s: Settings, io: IO, work: str) -> str:
    path = os.path.join(work, "weights.bin")
    try:
        io.fetch_weights(s.weights_bucket, s.weights_key, path)
    except Exception:  # noqa: BLE001 (any S3 failure is one code)
        raise JobError("weights_unavailable") from None
    if not hmac.compare_digest(sha256_file(path), s.weights_sha256):
        raise JobError("weights_mismatch")
    return path


def expires_at(value: Any) -> Optional[float]:
    """The ``expiresAt`` a set of links came with, as epoch seconds; None when absent or unreadable."""
    if not isinstance(value, str) or not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def expiring(io: IO, until: Optional[float]) -> bool:
    """Links that expire within ``REFRESH_MARGIN_S`` (an unknown expiry is refreshed only on failure)."""
    return until is not None and until - io.clock() < REFRESH_MARGIN_S


#: Fresh read links of the same attempt: (parts, expiresAt).
Refresh = Callable[[], tuple[list[dict], Optional[float]]]


def _same_part(parts: list[dict], number: int, size: int) -> dict:
    """The refreshed link of part ``number``: same number, same size, or ``input_unavailable``."""
    for p in parts:
        if isinstance(p, dict) and int(p.get("partNumber", -1)) == number and int(p.get("sizeBytes", -1)) == size:
            return p
    raise JobError("input_unavailable")


def _stream_input(
    io: IO,
    parts: list[dict],
    dest_path: str,
    until: Optional[float] = None,
    refresh: Optional[Refresh] = None,
) -> int:
    """Stream the parts in order into one file. With ``refresh``: fresh links before a part whose
    links expire within the margin, and once after a part failed (rewritten from its start)."""
    total = 0
    # The newest links of every part: a refresh replaces them all.
    current = list(parts)
    with open(dest_path, "wb") as fh:
        for first in sorted(parts, key=lambda x: int(x["partNumber"])):
            number, size = int(first["partNumber"]), int(first["sizeBytes"])
            if refresh is not None and expiring(io, until):
                current, until = refresh()
            p = _same_part(current, number, size)
            start = fh.tell()
            try:
                got = io.download(str(p["url"]), fh, size)
            except Exception:
                if refresh is None:
                    raise JobError("input_unavailable") from None
                fh.seek(start)
                fh.truncate()
                current, until = refresh()
                p = _same_part(current, number, size)
                try:
                    got = io.download(str(p["url"]), fh, size)
                except Exception:
                    raise JobError("input_unavailable") from None
            if got != size:
                raise JobError("input_size_mismatch")
            total += got
    return total


def tracks_match(result: dict, expect: list, tolerance_m: float = TRACK_TOLERANCE_M) -> bool:
    """The re-run found exactly the tracks the service stored (ids, and positions where given)."""
    got = {t.get("trackId"): t for t in result.get("tracks") or [] if isinstance(t, dict)}
    want = [e for e in expect if isinstance(e, dict) and isinstance(e.get("trackId"), str)]
    if len(want) != len(expect) or set(got) != {e["trackId"] for e in want}:
        return False
    for e in want:
        t = got[e["trackId"]]
        for k in ("avgXM", "avgYM"):
            if e.get(k) is None:
                continue
            try:
                if abs(float(t.get(k)) - float(e[k])) > tolerance_m:
                    return False
            except (TypeError, ValueError):
                return False
    return True


def _clip_ids(cut: dict) -> list[str]:
    """Every clip and reel id the cut names (each one's file is ``<id>.mp4``)."""
    ids: list[str] = []
    for r in cut.get("reels") or []:
        ids.append(str(r.get("reelId")))
        ids.extend(str(c.get("clipId")) for c in r.get("clips") or [])
    return ids


def _write_json(path: str, value: Any) -> str:
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(value, fh, separators=(",", ":"))
    return path


def _analysis(s: Settings, io: IO, work: str, spec: dict, video: str, weights: str) -> str:
    """A match or a trial day's analysis: the result path."""
    spec = {**spec, "videoPath": video, "detector": s.detector}
    job_path, out_path = os.path.join(work, "job.json"), os.path.join(work, "result.json")
    _write_json(job_path, spec)
    io.log("video-batch: analyse")
    if io.analyse(job_path, out_path, weights) != 0:
        raise JobError("worker_failed")
    return out_path


def _match_analysis(s: Settings, io: IO, work: str, spec: dict, video: str, weights: str) -> dict[str, str]:
    """A match: the result and, when the spec says ``trackingStore``, the tracking file it wrote
    (ADR 0080). A run that wrote no tracking file still uploads its result: the match then has no
    tracking store, and a recompute is refused for it."""
    if not spec.get("trackingStore"):
        return {"result.json": _analysis(s, io, work, spec, video, weights)}
    spec = {**spec, "videoPath": video, "detector": s.detector}
    job_path, out_path = os.path.join(work, "job.json"), os.path.join(work, "result.json")
    tracking = os.path.join(work, TRACKING_NAME)
    _write_json(job_path, spec)
    io.log("video-batch: analyse (with tracking file)")
    if io.analyse_tracking(job_path, out_path, weights, tracking) != 0:
        raise JobError("worker_failed")
    files = {"result.json": out_path}
    if os.path.isfile(tracking) and os.path.getsize(tracking) > 0:
        files[TRACKING_NAME] = tracking
    else:
        io.log("video-batch: no tracking file written")
    return files


def _tracking(s: Settings, io: IO, work: str, spec: dict, in_path: str) -> dict[str, str]:
    """A tracking job (Doha CPU job only): the result and, for a rewrite, the new tracking file."""
    if s.runner not in TRACKING_RUNNERS:
        raise JobError("worker_failed")
    job_path = _write_json(os.path.join(work, "tracking.json"), spec)
    out_path, parquet_out = os.path.join(work, "result.json"), os.path.join(work, TRACKING_NAME)
    io.log("video-batch: tracking")
    code = io.track(job_path, in_path, out_path, parquet_out)
    if code in (TRACKING_SPEC_REFUSED, TRACKING_FILE_REFUSED):
        raise JobError("tracking_file_refused")
    if code != 0:
        raise JobError("worker_failed")
    files = {"result.json": out_path}
    if spec.get("op") == "rewrite":
        if not os.path.isfile(parquet_out):
            raise JobError("result_invalid")
        files[TRACKING_NAME] = parquet_out
    return files


def _cut(s: Settings, io: IO, work: str, spec: dict, video: str, weights: str) -> dict[str, str]:
    """A clip job: re-run the analysis for the boxes, check its tracks, cut. Output name -> path."""
    analysis = {**(spec.get("analysis") or {}), "videoPath": video, "detector": s.detector}
    job_path = _write_json(os.path.join(work, "analysis.json"), analysis)
    analysed, boxes = os.path.join(work, "analysis-result.json"), os.path.join(work, "boxes.json")
    io.log("video-batch: analyse for boxes")
    if io.analyse_boxes(job_path, analysed, weights, boxes) != 0:
        raise JobError("worker_failed")
    try:
        with open(analysed, encoding="utf-8") as fh:
            found = json.load(fh)
    except (OSError, ValueError):
        raise JobError("result_invalid") from None
    # The keep list names stored track ids: a re-run that found other tracks would keep the wrong
    # person visible, so it stops here, before any clip is cut.
    if not tracks_match(found, list(spec.get("expectTracks") or [])):
        raise JobError("tracks_mismatch")
    cut = dict(spec.get("cut") or {})
    cut_path = _write_json(os.path.join(work, "cut.json"), cut)
    clips_dir, out_path = os.path.join(work, "clips"), os.path.join(work, "result.json")
    os.makedirs(clips_dir, mode=0o700, exist_ok=True)
    io.log("video-batch: cut")
    if io.cut(cut_path, video, boxes, clips_dir, out_path) != 0:
        raise JobError("worker_failed")
    files = {"result.json": out_path}
    for clip_id in _clip_ids(cut):
        path = os.path.join(clips_dir, f"{clip_id}.mp4")
        if not os.path.isfile(path):
            raise JobError("result_invalid")
        files[f"{clip_id}.mp4"] = path
    return files


def _score(io: IO, work: str, spec: dict) -> str:
    """A skills clip: the result path (no detector weights; the pose engine has its own)."""
    job_path = _write_json(os.path.join(work, "job.json"), spec)
    out_path = os.path.join(work, "result.json")
    io.log("video-batch: score")
    code = io.score(job_path, out_path)
    if code == SKILLS_NOT_CONFIGURED:
        raise JobError("engine_not_configured")
    if code != 0:
        raise JobError("worker_failed")
    return out_path


def _blur(s: Settings, io: IO, work: str, spec: dict, video: str, weights: str) -> dict[str, str]:
    """The face-blur pass (Doha CPU job only): the result and the blurred copy. Output name -> path."""
    if s.runner not in BLUR_RUNNERS:
        raise JobError("worker_failed")
    spec_path = _write_json(os.path.join(work, "blur.json"), spec)
    out_video, out_path = os.path.join(work, "blurred.mp4"), os.path.join(work, "result.json")
    io.log("video-batch: blur")
    code = io.blur(spec_path, video, out_video, out_path, weights)
    if code == BLUR_SPEC_REFUSED:
        raise JobError("blur_version_unknown")
    if code != 0 or not os.path.isfile(out_video):
        raise JobError("worker_failed")
    return {"result.json": out_path, "blurred.mp4": out_video}


def run(s: Settings, io: IO) -> int:
    """One job end to end. Returns the process exit code (0 only when the result was accepted)."""
    global _cleaning
    cb = Callback(s, io)
    signed = s.source == "signed-url"
    # The in-memory volume: always for signed-url, and for the Doha CPU job when it has one.
    scratch = s.scratch_dir
    if scratch and not is_scratch_volume(scratch):
        # No in-memory volume mounted there (a missing directory, a link, or a plain directory on the
        # image's disk): nothing may be read, so not even start is called (the poll settles it).
        io.log("video-batch: no scratch volume")
        return 4
    work = tempfile.mkdtemp(prefix="vjob-", dir=scratch if scratch else s.work_root)
    os.chmod(work, 0o700)
    # In the volume, the analysis processes write their frames there too (TMPDIR).
    old_tmp = os.environ.get("TMPDIR")
    if scratch:
        os.environ["TMPDIR"] = work
    try:
        io.log("video-batch: start")
        started = cb.start()
        kind = started.get("kind") or "match"
        if kind not in KINDS:
            raise JobError("worker_failed")
        # The face-blur pass makes the GPU job's input: it never runs outside the Doha CPU job.
        if kind == "blur" and s.runner not in BLUR_RUNNERS:
            raise JobError("worker_failed")
        # A tracking job reads a match's tracking data: the Doha CPU job only, by its parts.
        if kind == "tracking" and (s.runner not in TRACKING_RUNNERS or signed):
            raise JobError("worker_failed")
        spec = dict(started.get("spec") or {})
        # The weights gate comes before any video is read (a skills clip and a tracking job use no
        # detector).
        weights = ""
        if kind not in ("skills", "tracking"):
            io.log("video-batch: weights")
            weights = _fetch_weights(s, io, work)
        video = os.path.join(work, TRACKING_NAME if kind == "tracking" else "input.video")

        def checked_input(answer: dict) -> list[dict]:
            parts = list(answer.get("input") or [])
            if kind == "tracking":
                # One file, the tracking data: never anything in the stored video's raw/ prefix.
                if len(parts) != 1 or not isinstance(parts[0], dict) or is_raw_url(str(parts[0].get("url") or "")):
                    raise JobError("input_unavailable")
                return parts
            if signed:
                parts = signed_url_input(parts)
                # Only the face-blurred copy in derived/: never the original, whatever the API sent.
                if not is_derived_url(str(parts[0].get("url") or "")):
                    raise JobError("input_unavailable")
            return parts

        def refresh_input() -> tuple[list[dict], Optional[float]]:
            # V4: fresh read links of this attempt, checked like the first ones.
            try:
                fresh = cb.call("input")
            except JobError:
                raise JobError("input_unavailable") from None
            return checked_input(fresh), expires_at(fresh.get("expiresAt"))

        _stream_input(io, checked_input(started), video, expires_at(started.get("expiresAt")), refresh_input)
        t0 = io.monotonic()
        if kind == "blur":
            files = _blur(s, io, work, spec, video, weights)
        elif kind in CLIP_KINDS:
            files = _cut(s, io, work, spec, video, weights)
        elif kind == "skills":
            files = {"result.json": _score(io, work, spec)}
        elif kind == "tracking":
            files = _tracking(s, io, work, spec, video)
        elif kind == "match":
            files = _match_analysis(s, io, work, spec, video, weights)
        else:
            files = {"result.json": _analysis(s, io, work, spec, video, weights)}
        gpu_seconds = min(MAX_GPU_SECONDS, max(1, math.ceil(io.monotonic() - t0)))
        out_path = files["result.json"]
        try:
            with open(out_path, encoding="utf-8") as fh:
                result = json.load(fh)
        except (OSError, ValueError):
            raise JobError("result_invalid") from None
        # What the machine actually did, measured here (the worker's own figure is a planning estimate).
        result["gpuSeconds"] = gpu_seconds
        result["runner"] = s.runner
        _write_json(out_path, result)
        io.log("video-batch: upload")
        wanted = [
            {
                "name": name,
                "contentType": content_type_of(name),
                "sizeBytes": os.path.getsize(path),
            }
            for name, path in files.items()
        ]
        def output_urls(names: list[str]) -> tuple[dict, Optional[float]]:
            answer = cb.call("outputs", outputs=[w for w in wanted if w["name"] in names])
            got = {u.get("name"): u for u in answer.get("urls") or [] if isinstance(u, dict)}
            return got, expires_at(answer.get("expiresAt"))

        def put(name: str, target: Optional[dict]) -> int:
            if not target:
                raise JobError("upload_failed")
            url = str(target.get("url") or "")
            # Never the stored video's raw/ prefix. Signed-url: only Doha's derived/ job outputs, and
            # only a file this job made inside the volume.
            if is_raw_url(url) or (signed and (not is_derived_url(url) or not within(work, files[name]))):
                raise JobError("upload_failed")
            content_type = content_type_of(name)
            headers = signed_upload_headers(target, content_type)
            try:
                return io.upload(url, files[name], content_type, headers)
            except Exception:  # noqa: BLE001
                return 0

        # Clips first, the result last: the service loads the result only once every file is up.
        order = sorted(files, key=lambda n: n == "result.json")
        by_name, until = output_urls(order)
        for i, name in enumerate(order):
            if expiring(io, until):
                # V4: the upload links are about to expire; fresh ones for the files still to go.
                by_name, until = output_urls(order[i:])
            status = put(name, by_name.get(name))
            if status == 0 or status in LINK_REFUSED:
                # Retried once with a fresh link (an expired one is refused); create-only either way.
                by_name, until = output_urls(order[i:])
                status = put(name, by_name.get(name))
            if not 200 <= status < 300:
                raise JobError("upload_failed")
        cb.call("complete", status="succeeded", gpuSeconds=gpu_seconds)
        io.log("video-batch: done")
        return 0
    except JobError as e:
        io.log(f"video-batch: failed ({e.code})")
        try:
            cb.call("complete", status="failed", errorCode=e.code)
        except JobError:
            pass  # the service's poll sees the job fail and settles it
        return 4
    finally:
        _cleaning = True
        try:
            shutil.rmtree(work, ignore_errors=True)
            if scratch:
                clear_scratch(scratch)
                if old_tmp is None:
                    os.environ.pop("TMPDIR", None)
                else:
                    os.environ["TMPDIR"] = old_tmp
        finally:
            _cleaning = False
            # The cleanup is done: a stop timer armed by SIGTERM is not needed any more.
            _disarm_hard_exit()


def self_check(gpu: bool) -> int:
    """The image's health check: ffmpeg present, a writable temp dir, and (``--gpu``) CUDA visible."""
    if shutil.which("ffmpeg") is None:
        print("self-check: ffmpeg missing", file=sys.stderr)
        return 1
    with tempfile.TemporaryDirectory():
        pass
    if gpu:
        try:
            import torch  # noqa: PLC0415

            if not torch.cuda.is_available():
                print("self-check: no CUDA device", file=sys.stderr)
                return 1
        except ImportError:
            print("self-check: torch missing", file=sys.stderr)
            return 1
    return 0


def cli(argv: Optional[list[str]] = None) -> int:
    """The image's entry point: ``--self-check`` (health), else run the one job its environment names."""
    ap = argparse.ArgumentParser(description="Academorix video analysis: one Cloud Run or AWS Batch job")
    ap.add_argument("--self-check", action="store_true", help="health check, then exit")
    ap.add_argument("--gpu", action="store_true", help="with --self-check: require a CUDA device")
    args = ap.parse_args(argv)
    if args.self_check:
        return self_check(args.gpu)
    install_stop_handlers()
    s = Settings.from_env(dict(os.environ))
    return run(s, io_for(s))


def io_for(s: Settings) -> IO:
    """The real IO for this job: the weights come from the store its settings name."""
    return IO(fetch_weights=gcs_fetch_weights if s.weights_store == "gcs" else default_fetch_weights)


if __name__ == "__main__":
    raise SystemExit(cli())
