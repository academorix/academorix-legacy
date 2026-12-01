"""The worker images' build context carries code only (CTO ruling 27 Nov 2026).

No footage, no model weights, no data and no environment file may reach `docker build` for any worker
image (`Dockerfile`, `Dockerfile.cpu`, `Dockerfile.gpu`): the EU Artifact Registry repository holds
code only, and weights are downloaded at job start from the Doha models bucket. This test reads
`.dockerignore` with Docker's own rules (paths from the context root, `**` any depth, a matched
directory excludes everything under it) and fails if:

- any forbidden kind of file (video, weights, data, `.env*`) would be in the context, in the real
  directory or in a list of likely mistakes;
- the files the images need (the worker package, the requirements, `pyproject.toml`, the tests and
  their JSON fixtures) would be left out;
- a Dockerfile copies anything but those (a `COPY .` would bypass the review of what is sent), or
  fetches anything at build time.
"""

from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

#: The worker directory (the build context): src/worker/__tests__/ is three levels below it.
ROOT = Path(__file__).resolve().parents[3]
DOCKERFILES = ("Dockerfile", "Dockerfile.cpu", "Dockerfile.gpu")

VIDEO = (".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v", ".mts", ".y4m")
WEIGHTS = (".pt", ".pth", ".onnx", ".safetensors", ".ckpt", ".bin", ".engine")
#: The only kinds of file the context may hold.
ALLOWED_SUFFIXES = (".py", ".json", ".txt", ".toml", ".md", ".yaml", ".yml")
ALLOWED_NAMES = (".gitignore", ".dockerignore", *DOCKERFILES)


def _patterns() -> list[str]:
    lines = (ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
    out = []
    for line in lines:
        p = line.strip()
        if not p or p.startswith("#"):
            continue
        assert not p.startswith("!"), "no exceptions: an exception could re-include weights or footage"
        out.append(p)
    return out


def _regex(pattern: str) -> re.Pattern[str]:
    """Docker's .dockerignore match: from the context root; `**` any depth; a directory covers its contents."""
    p = pattern.lstrip("/").rstrip("/")
    i, rx = 0, ""
    while i < len(p):
        if p.startswith("**/", i):
            rx += "(?:.*/)?"
            i += 3
        elif p.startswith("**", i):
            rx += ".*"
            i += 2
        elif p[i] == "*":
            rx += "[^/]*"
            i += 1
        elif p[i] == "?":
            rx += "[^/]"
            i += 1
        else:
            rx += re.escape(p[i])
            i += 1
    return re.compile(f"^{rx}(?:/.*)?$")


PATTERNS = [_regex(p) for p in _patterns()]


def excluded(rel: str) -> bool:
    return any(rx.match(rel) for rx in PATTERNS)


def context_files() -> list[str]:
    """Every file `docker build` would be sent from the worker directory."""
    out = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        rel_dir = os.path.relpath(dirpath, ROOT)
        rel_dir = "" if rel_dir == "." else rel_dir
        # A directory the rules exclude is not walked (as Docker skips it).
        dirnames[:] = [d for d in dirnames if not excluded(f"{rel_dir}/{d}".lstrip("/"))]
        for f in filenames:
            rel = f"{rel_dir}/{f}".lstrip("/")
            if not excluded(rel):
                out.append(rel)
    return sorted(out)


def forbidden(rel: str) -> bool:
    name = rel.rsplit("/", 1)[-1].lower()
    parts = rel.lower().split("/")
    return (
        name.endswith(VIDEO + WEIGHTS)
        or name == ".env"
        or name.startswith(".env.")
        or any(seg in ("data", "models", "weights", "clips", "samples", "footage") for seg in parts[:-1])
    )


@pytest.mark.parametrize(
    "rel",
    [
        ".env",
        ".env.production",
        "src/worker/.env.local",
        "models/rfdetr-small-coco/rf-detr-small.pth",
        "weights/football.pt",
        "src/worker/detectors/rfdetr.onnx",
        "export/model.safetensors",
        "export/openvino/model.bin",
        "export/openvino/model.xml",
        "data/athletes.csv",
        "clips/vrl_00000001.mp4",
        "src/worker/__tests__/fixtures/match.mp4",
        "src/worker/skills/__tests__/fixtures/keepups.mov",
        "footage/training.mkv",
        "samples/sample-adult-football-17s.webm",
        ".bench/samples/LICENCE.txt",
        ".bench/models/rfdetr-small-coco/rf-detr-small.pth",
        ".venv/lib/python3.12/site-packages/torch/__init__.py",
    ],
)
def test_likely_mistakes_never_reach_the_context(rel):
    assert excluded(rel), f"{rel} would be sent to docker build"


@pytest.mark.parametrize(
    "rel",
    [
        "src/worker/batch.py",
        "src/worker/detectors/weights.py",
        "src/worker/skills/run.py",
        "pyproject.toml",
        "requirements-gpu.txt",
        "requirements-cpu.txt",
        "src/worker/__tests__/batch_test.py",
        "src/worker/skills/__tests__/fixtures/keepups.json",
    ],
)
def test_the_code_the_images_need_stays_in(rel):
    assert not excluded(rel), f"{rel} is needed by an image"


def test_the_real_context_holds_no_footage_weights_data_or_env_file():
    files = context_files()
    assert "src/worker/batch.py" in files and "requirements-gpu.txt" in files
    bad = [f for f in files if forbidden(f)]
    assert bad == [], f"would reach an image: {bad}"
    odd = [
        f
        for f in files
        if not f.endswith(ALLOWED_SUFFIXES) and f.rsplit("/", 1)[-1] not in ALLOWED_NAMES
    ]
    assert odd == [], f"not code: {odd}"


@pytest.mark.parametrize("dockerfile", DOCKERFILES)
def test_each_image_copies_code_only_and_fetches_nothing(dockerfile):
    text = (ROOT / dockerfile).read_text(encoding="utf-8")
    sources = []
    for line in text.splitlines():
        m = re.match(r"^\s*(COPY|ADD)\s+(.*)$", line)
        if not m:
            continue
        assert m.group(1) == "COPY", f"{dockerfile}: ADD can fetch URLs and unpack archives"
        args = [a for a in m.group(2).split() if not a.startswith("--")]
        if "--from=build" in m.group(2):
            continue
        sources.extend(args[:-1])
    allowed = {"requirements-gpu.txt", "requirements-cpu.txt", "pyproject.toml", "src", "./"}
    assert sources, f"{dockerfile} copies nothing?"
    assert set(sources) <= allowed, f"{dockerfile} copies {sorted(set(sources) - allowed)}"
    assert not re.search(r"(curl|wget|gsutil|gcloud storage|huggingface-cli)\s", text), (
        f"{dockerfile} fetches something at build time (weights come at job start)"
    )


def test_the_gpu_image_reads_by_signed_url_into_ram_under_an_init():
    text = (ROOT / "Dockerfile.gpu").read_text(encoding="utf-8")
    for setting in (
        "VIDEO_RUNNER=cloudrun-gpu",
        "WEIGHTS_STORE=gcs",
        "VIDEO_SOURCE=signed-url",
        "VIDEO_SCRATCH_DIR=/scratch",
    ):
        assert setting in text, setting
    assert "WORK_ROOT" not in text, "the GPU job writes to the in-memory volume only"
    assert 'ENTRYPOINT ["/usr/bin/tini", "--", "academorix-video-batch"]' in text
    assert "USER 10001" in text
