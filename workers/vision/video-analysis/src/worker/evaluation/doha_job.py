"""The in-region detector evaluation job (ACA-850): Cloud Run in me-central1, numbers out.

**Design only in this phase.** Nothing here is deployed, scheduled or pointed at a real bucket, and
it refuses academy footage outright (``footage_gate``): it reads synthetic and openly licensed adult
clips only. The design, the infrastructure it needs and what it never does are in
``cbc6fc6270:docs/plans/video-eval-doha-2026-11-27.md``.

Shape: a CPU Cloud Run job in GCP me-central1 (Doha), 8 vCPU / 32 GiB, the worker's CPU image
(``Dockerfile.cpu``) with this module as its command. The evaluation bucket
``<project>-vision-eval`` is mounted as a Cloud Storage volume at ``/eval`` and the models bucket
``<project>-vision-models`` read-only at ``/models`` (``infra/gcp-vision``). The job:

1. reads ``manifests/<run>.json`` and refuses it unless every check in ``parse_manifest`` holds
   (region, bucket, sources, models, clip length, object keys), before it opens any clip;
2. checks each weights file's SHA-256 against the register, then for every model and every clip
   copies the clip to the job's in-memory ``/tmp``, runs ``predict.predict_video`` (the worker's own
   detector, ByteTrack and PaddleOCR settings) at 1 frame a second, keeps the predictions in memory
   and deletes the copy, also when a step fails;
3. scores everything with ``compare`` / ``scoring`` and ``family_bar`` (the code the local harness
   uses), every model on the same clips, the generic weights first as the baseline;
4. writes ``reports/<run>.json`` and ``reports/<run>.md``, numbers only (``assert_numbers_only``),
   and nothing else. A report is never overwritten.

Frames, crops, label files and prediction files never leave the job: clips and labels stay in the
bucket, which deletes everything 30 days after upload.

    python -I -m worker.evaluation.doha_job --manifest manifests/eval-2026-12-01a.json \\
        --eval-root /eval --models-root /models --workdir /tmp/eval
"""

from __future__ import annotations

import argparse
import json
import os
import re
from dataclasses import dataclass
from typing import Any, Callable, Mapping, Optional, Protocol, Sequence

from ..detectors.weights import (
    DEFAULT_WEIGHTS_KEY,
    REGISTER,
    RFDETR_SMALL_FOOTBALL_V2,
    DetectorWeights,
    thresholds_for,
)
from .compare import compare, markdown
from .family_bar import family_bar, label_agreement
from .footage_gate import check_source
from .sets import CLASSES, Box, EvalFileError, EvalSet, Predictions, check_no_person_fields, parse_eval_set

MANIFEST_VERSION = "1"
REGION = "me-central1"
# infra/gcp-vision main.tf: local.names.eval = "${var.project}-vision-eval".
EVAL_BUCKET_SUFFIX = "-vision-eval"
FPS = 1
# The sample plan (phase-1 report section 3d): about 20 clips of 90 seconds at 1 frame a second,
# about 1,800 labelled frames per model. A clip longer than 90 seconds is refused (minimisation).
MAX_CLIP_SECONDS = 90
MAX_CLIPS = 40
PLAN_CLIPS = 20
PLAN_FRAMES = PLAN_CLIPS * MAX_CLIP_SECONDS * FPS
MIN_FRAMES = 1500

# Register keys a run may compare with the generic baseline before they are shipped. Empty: a v3
# trained on footage we hold the rights to is added here, with its register record, in its own
# reviewed change once its consent purpose and DPIA row exist (ADR 0073 decision 5).
IN_REGION_CANDIDATES: frozenset[str] = frozenset()
# Never loaded in the region, whatever the candidates say: its training data's licence is unclear and
# its file stays on the owner's Mac (ADR 0073 decision 4).
NEVER_IN_REGION: frozenset[str] = frozenset({RFDETR_SMALL_FOOTBALL_V2.key})

PREFIX = {"video": "clips/", "labels": "labels/", "secondLabels": "labels/", "licence": "licences/"}
REPORT_PREFIX = "reports/"
_RUN_ID = re.compile(r"^[a-z0-9][a-z0-9-]{2,47}$")
_CLIP_ID = re.compile(r"^[a-z0-9][a-z0-9-]{1,39}$")
_BUCKET = re.compile(r"^[a-z0-9][a-z0-9-]{1,50}$")
_OBJECT = re.compile(r"^[a-z0-9][a-z0-9/_.-]{0,199}$")
_CLIP_KEYS = {"clipId", "source", "video", "labels", "secondLabels", "licence", "durationS"}
_MANIFEST_KEYS = {"version", "runId", "region", "bucket", "fps", "models", "clips"}


class ManifestError(ValueError):
    """The run manifest is malformed or asks for something the job must not do."""


@dataclass(frozen=True)
class Clip:
    """One clip of an evaluation run: its source kind, video, labels and licence."""

    clip_id: str
    source: str
    video: str
    labels: str
    duration_s: float
    second_labels: Optional[str] = None
    licence: Optional[str] = None


@dataclass(frozen=True)
class Manifest:
    """One evaluation run: the bucket, the weights records to compare and the clips."""

    run_id: str
    bucket: str
    models: tuple[DetectorWeights, ...]
    clips: tuple[Clip, ...]
    fps: int = FPS


def model_record(
    key: object,
    candidates: frozenset[str] = IN_REGION_CANDIDATES,
    register: Mapping[str, DetectorWeights] = REGISTER,
) -> DetectorWeights:
    """The register record a run may load in the region, or a refusal."""
    k = key.strip() if isinstance(key, str) else ""
    if k in NEVER_IN_REGION:
        raise ManifestError(f"{k} is not shipped and is never loaded in the region (ADR 0073 decision 4)")
    rec = register.get(k)
    if rec is None:
        raise ManifestError(f"detector weights {k[:40]!r} are not in the register")
    if not rec.shipped and k not in candidates:
        raise ManifestError(f"{k} is neither shipped nor an evaluation candidate")
    if not rec.sha256:
        raise ManifestError(f"{k} has no SHA-256 in the register")
    return rec


def _object_key(raw: object, field: str) -> str:
    if not isinstance(raw, str) or not _OBJECT.match(raw) or ".." in raw or "//" in raw:
        raise ManifestError(f"{field}: not an object key")
    if not raw.startswith(PREFIX[field]):
        raise ManifestError(f"{field}: must be under {PREFIX[field]}")
    return raw


def _clip(raw: object) -> Clip:
    if not isinstance(raw, Mapping):
        raise ManifestError("clips: each clip is an object")
    # The source first: academy footage is refused before anything else about the clip is read.
    source = check_source(raw.get("source"), in_region=True)
    extra = set(raw) - _CLIP_KEYS
    if extra:
        raise ManifestError(f"clip: unexpected fields {sorted(extra)}")
    clip_id = raw.get("clipId")
    if not isinstance(clip_id, str) or not _CLIP_ID.match(clip_id):
        raise ManifestError("clip: clipId must be a short opaque id (no names)")
    duration = raw.get("durationS")
    if isinstance(duration, bool) or not isinstance(duration, (int, float)) or not 0 < duration <= MAX_CLIP_SECONDS:
        raise ManifestError(f"clip {clip_id}: durationS must be above 0 and at most {MAX_CLIP_SECONDS}")
    # A licensed adult clip names its licence file; a synthetic one may.
    needs_licence = source == "licensed_adult" or raw.get("licence") is not None
    licence = _object_key(raw.get("licence"), "licence") if needs_licence else None
    second = raw.get("secondLabels")
    return Clip(
        clip_id=clip_id,
        source=source,
        video=_object_key(raw.get("video"), "video"),
        labels=_object_key(raw.get("labels"), "labels"),
        duration_s=float(duration),
        second_labels=_object_key(second, "secondLabels") if second is not None else None,
        licence=licence,
    )


def parse_manifest(
    data: object,
    candidates: frozenset[str] = IN_REGION_CANDIDATES,
    register: Mapping[str, DetectorWeights] = REGISTER,
) -> Manifest:
    """A run manifest, or a refusal. Pure: it reads nothing but ``data``."""
    if not isinstance(data, Mapping):
        raise ManifestError("manifest: not an object")
    # Academy footage is refused before any other check, so the refusal names the real reason.
    for c in data.get("clips") or []:
        if isinstance(c, Mapping):
            check_source(c.get("source"), in_region=True)
    try:
        check_no_person_fields(data, "manifest")
    except EvalFileError as e:
        raise ManifestError(str(e)) from None
    extra = set(data) - _MANIFEST_KEYS
    if extra:
        raise ManifestError(f"manifest: unexpected fields {sorted(extra)}")
    if str(data.get("version")) != MANIFEST_VERSION:
        raise ManifestError("manifest: unsupported version")
    run_id = data.get("runId")
    if not isinstance(run_id, str) or not _RUN_ID.match(run_id):
        raise ManifestError("manifest: runId must be a short lowercase id")
    if data.get("region") != REGION:
        raise ManifestError(f"manifest: the evaluation runs in {REGION} only")
    bucket = data.get("bucket")
    if not isinstance(bucket, str) or not _BUCKET.match(bucket) or not bucket.endswith(EVAL_BUCKET_SUFFIX):
        raise ManifestError(f"manifest: bucket must be the evaluation bucket (<project>{EVAL_BUCKET_SUFFIX})")
    if data.get("fps") != FPS:
        raise ManifestError(f"manifest: labels and predictions are at {FPS} frame a second")
    raw_models = data.get("models")
    if not isinstance(raw_models, list) or not raw_models:
        raise ManifestError("manifest: models must list at least the generic weights")
    keys = [m.get("weightsKey") if isinstance(m, Mapping) else None for m in raw_models]
    if keys[0] != DEFAULT_WEIGHTS_KEY:
        raise ManifestError(f"manifest: the first model is the baseline, {DEFAULT_WEIGHTS_KEY}")
    if len(set(map(str, keys))) != len(keys):
        raise ManifestError("manifest: a model is listed twice")
    models = tuple(model_record(k, candidates, register) for k in keys)
    raw_clips = data.get("clips")
    if not isinstance(raw_clips, list) or not raw_clips or len(raw_clips) > MAX_CLIPS:
        raise ManifestError(f"manifest: clips must list 1 to {MAX_CLIPS} clips")
    clips = tuple(_clip(c) for c in raw_clips)
    if len({c.clip_id for c in clips}) != len(clips):
        raise ManifestError("manifest: a clipId is listed twice")
    return Manifest(run_id=run_id, bucket=bucket, models=models, clips=clips)


_FRAME_NO = re.compile(r"(\d+)(?=\.[A-Za-z]+$)")
# Attributes the labelling project may carry (track and shirt number); "occluded" and "keyframe"
# are the tool's own and are ignored. Any other attribute (a free-text note could hold a name) is
# refused.
_TRACK_ATTRS = ("track_id", "track")
_IGNORED_ATTRS = {"occluded", "keyframe"}


def labels_from_coco(coco: Mapping, clip: Clip) -> EvalSet:
    """A clip's labels from the labelling tool's COCO export (CVAT and Label Studio both write COCO).

    Frames are keyed by the second (the number at the end of each image's file name, labels at 1
    frame a second). Categories must be exactly the four classes; attributes are the track and the
    shirt number only. The tool writes the export to the evaluation bucket; it is converted here,
    inside the job, and never downloaded."""
    # COCO's categories carry a "name" (the class); images and annotations must carry no person.
    try:
        check_no_person_fields(coco.get("images", []), "labels")
        check_no_person_fields(coco.get("annotations", []), "labels")
    except EvalFileError as e:
        raise ManifestError(str(e)) from None
    names: dict[int, str] = {}
    for c in coco.get("categories", []):
        n = str(c.get("name", "")).strip().lower()
        if n not in CLASSES:
            raise ManifestError(f"labels {clip.clip_id}: category {n[:20]!r} is not one of the four classes")
        names[int(c["id"])] = n
    frame_of: dict[int, str] = {}
    for im in coco.get("images", []):
        m = _FRAME_NO.search(str(im.get("file_name", "")))
        if m is None:
            raise ManifestError(f"labels {clip.clip_id}: an image name carries no frame number")
        frame_of[int(im["id"])] = str(int(m.group(1)))
    frames: dict[str, list[Box]] = {k: [] for k in frame_of.values()}
    for a in coco.get("annotations", []):
        attrs = dict(a.get("attributes") or {})
        extra = set(attrs) - set(_TRACK_ATTRS) - {"shirt"} - _IGNORED_ATTRS
        if extra:
            raise ManifestError(f"labels {clip.clip_id}: attributes {sorted(extra)} are not allowed")
        track = _int_attr(next((attrs[k] for k in _TRACK_ATTRS if attrs.get(k) not in (None, "")), None), "track", clip)
        shirt = _int_attr(attrs.get("shirt"), "shirt", clip)
        if shirt is not None and not 0 <= shirt <= 99:
            raise ManifestError(f"labels {clip.clip_id}: shirt must be 0-99")
        x, y, w, h = (float(v) for v in a["bbox"])
        if w <= 0 or h <= 0:
            continue
        cls = names.get(int(a["category_id"]))
        if cls is None:
            raise ManifestError(f"labels {clip.clip_id}: an annotation has no known category")
        key = frame_of.get(int(a["image_id"]))
        if key is None:
            raise ManifestError(f"labels {clip.clip_id}: an annotation names an unknown image")
        frames[key].append(Box(cls=cls, box=(x, y, x + w, y + h), track=track, shirt=shirt))
    return EvalSet(set_id=clip.clip_id, kind=clip.source, frames=frames)


def _int_attr(value: object, name: str, clip: Clip) -> Optional[int]:
    """A whole-number attribute (the tool may write it as text), or None when it is empty."""
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        raise ManifestError(f"labels {clip.clip_id}: {name} must be a whole number")
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    raise ManifestError(f"labels {clip.clip_id}: {name} must be a whole number")


def load_labels(data: object, clip: Clip) -> EvalSet:
    """An ``EvalSet`` file or a COCO export; either way checked against the clip it belongs to."""
    if not isinstance(data, Mapping):
        raise ManifestError(f"labels {clip.clip_id}: not an object")
    if "annotations" in data:
        s = labels_from_coco(data, clip)
    else:
        try:
            s = parse_eval_set(data)
        except EvalFileError as e:
            raise ManifestError(f"labels {clip.clip_id}: {e}") from None
    check_source(s.kind, in_region=True)
    if s.kind != clip.source:
        raise ManifestError(f"labels {clip.clip_id}: kind {s.kind!r} is not the clip's source {clip.source!r}")
    if s.set_id and s.set_id != clip.clip_id:
        raise ManifestError(f"labels {clip.clip_id}: setId {s.set_id!r} is another clip's")
    return EvalSet(set_id=clip.clip_id, kind=s.kind, frames=s.frames, unmapped=s.unmapped)


class EvalStore(Protocol):
    """The evaluation bucket as the job sees it."""

    def read_json(self, key: str) -> Any:
        """Read a JSON object from the bucket."""
        ...

    def copy_to(self, key: str, dest: str) -> None:
        """Copy an object to a local file (which must not exist)."""
        ...

    def write_report(self, key: str, data: bytes) -> None:
        """Write a report object (under the reports prefix only)."""
        ...


class LocalDirStore:
    """The evaluation bucket mounted as a directory (a Cloud Storage volume on Cloud Run, a folder on
    a developer machine for synthetic data). Keys never leave the root; reports are written once,
    under ``reports/`` only."""

    def __init__(self, root: str) -> None:
        self.root = os.path.realpath(root)

    def _path(self, key: str) -> str:
        if not isinstance(key, str) or not _OBJECT.match(key) or ".." in key:
            raise ManifestError("not an object key")
        p = os.path.realpath(os.path.join(self.root, key))
        if not p.startswith(self.root + os.sep):
            raise ManifestError("object key outside the bucket")
        return p

    def read_json(self, key: str) -> Any:
        """Read a JSON object from the mounted bucket."""
        with open(self._path(key), encoding="utf-8") as fh:
            return json.load(fh)

    def copy_to(self, key: str, dest: str) -> None:
        """Copy an object to a new local file (never overwrites)."""
        with open(self._path(key), "rb") as src, open(dest, "xb") as out:
            for chunk in iter(lambda: src.read(1 << 20), b""):
                out.write(chunk)

    def write_report(self, key: str, data: bytes) -> None:
        """Write a new report object; refused outside the reports prefix."""
        if not key.startswith(REPORT_PREFIX):
            raise ManifestError(f"the job writes under {REPORT_PREFIX} only")
        p = self._path(key)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "xb") as fh:
            fh.write(data)


# A predictor runs one register record over one local clip: (record, weights path, clip path,
# clip id, fps, source) -> predictions. The real one is predict.predict_video; tests pass a fake.
Predictor = Callable[[DetectorWeights, str, str, str, float, str], Predictions]
Verifier = Callable[[str, DetectorWeights], None]


def real_predictor(rec: DetectorWeights, weights: str, video: str, clip_id: str, fps: float, source: str) -> Predictions:
    """Predict on one clip with the real pipeline (needs the ML packages)."""
    from .predict import predict_video

    return predict_video(rec.key, weights, video, clip_id, fps, 0.05, weights_key=rec.key, source=source)


def real_verifier(path: str, rec: DetectorWeights) -> None:
    """Refuse weights whose SHA-256 is not the record's."""
    from ..detectors.rfdetr import verify_digest

    verify_digest(path, rec)


# Report values that may be text; everything else is a number, a boolean or null.
_TEXT_KEYS = {"model", "setId", "kind", "default", "challenger", "call", "reason", "runId", "region", "weightsKey", "sha256"}
_KEY = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")


def assert_numbers_only(value: object, where: str = "report", key: str = "") -> None:
    """Refuse a report that carries anything but numbers and a few short words (never a box, a
    frame, a crop, a label, a file path or a name)."""
    if isinstance(value, Mapping):
        for k, v in value.items():
            if not isinstance(k, str) or not _KEY.match(k):
                raise ManifestError(f"{where}: key {str(k)[:20]!r} is not allowed")
            assert_numbers_only(v, f"{where}.{k}", k)
    elif isinstance(value, list):
        for i, v in enumerate(value):
            if not isinstance(v, Mapping):
                raise ManifestError(f"{where}[{i}]: only objects may be listed (a list of numbers is a box)")
            assert_numbers_only(v, f"{where}[{i}]", key)
    elif isinstance(value, str):
        if key not in _TEXT_KEYS or len(value) > 120 or "\n" in value or "/" in value:
            raise ManifestError(f"{where}: text is not allowed here")
    elif value is not None and not isinstance(value, (bool, int, float)):
        raise ManifestError(f"{where}: {type(value).__name__} is not allowed")


def sample_plan(sets: Mapping[str, EvalSet]) -> dict:
    """Whether the run reaches the sample plan; a run below it is reported as underpowered."""
    frames = sum(len(s.frames) for s in sets.values())
    met = len(sets) >= PLAN_CLIPS and frames >= MIN_FRAMES
    return {"clips": len(sets), "labelledFrames": frames, "plannedClips": PLAN_CLIPS, "plannedFrames": PLAN_FRAMES, "minFrames": MIN_FRAMES, "met": met}


def run(
    manifest_key: str,
    store: EvalStore,
    *,
    models_root: str,
    workdir: str,
    predictor: Predictor = real_predictor,
    verifier: Verifier = real_verifier,
    candidates: frozenset[str] = IN_REGION_CANDIDATES,
    register: Mapping[str, DetectorWeights] = REGISTER,
) -> dict:
    """One evaluation run: manifest in, numbers-only report out (also returned)."""
    m = parse_manifest(store.read_json(manifest_key), candidates, register)
    sets: dict[str, EvalSet] = {}
    seconds: dict[str, EvalSet] = {}
    for c in m.clips:
        sets[c.clip_id] = load_labels(store.read_json(c.labels), c)
        if c.second_labels:
            seconds[c.clip_id] = load_labels(store.read_json(c.second_labels), c)
    weights: dict[str, str] = {}
    for rec in m.models:
        path = os.path.join(models_root, rec.object_key)
        verifier(path, rec)
        weights[rec.key] = path
    os.makedirs(workdir, mode=0o700, exist_ok=True)
    preds: dict[tuple[str, str], Predictions] = {}
    for rec in m.models:
        for c in m.clips:
            local = os.path.join(workdir, f"{c.clip_id}{os.path.splitext(c.video)[1]}")
            try:
                store.copy_to(c.video, local)
                p = predictor(rec, weights[rec.key], local, c.clip_id, float(m.fps), c.source)
            finally:
                if os.path.exists(local):
                    os.remove(local)
            if p.set_id != c.clip_id:
                raise ManifestError(f"predictions for {c.clip_id} name another clip")
            preds[(rec.key, c.clip_id)] = Predictions(
                model=rec.key, set_id=c.clip_id, frames=p.frames, track_shirts=p.track_shirts, track_confidence=p.track_confidence
            )
    thresholds = {rec.key: thresholds_for(rec) for rec in m.models}
    report = compare(sets, preds, thresholds, default=m.models[0].key)
    bars: dict[str, dict[str, Optional[dict]]] = {}
    for rec in m.models:
        bars[rec.key] = {}
        for c in m.clips:
            fb = family_bar(sets[c.clip_id], preds[(rec.key, c.clip_id)], thresholds[rec.key])
            bars[rec.key][c.clip_id] = fb.as_dict() if fb else None
    report["familyBar"] = bars
    report["labelAgreement"] = {k: label_agreement(sets[k], s) for k, s in seconds.items()}
    report["samplePlan"] = sample_plan(sets)
    report["run"] = {
        "runId": m.run_id,
        "region": REGION,
        "fps": m.fps,
        "models": [{"weightsKey": rec.key, "sha256": rec.sha256} for rec in m.models],
    }
    assert_numbers_only(report)
    store.write_report(f"{REPORT_PREFIX}{m.run_id}.json", json.dumps(report, indent=1).encode())
    store.write_report(f"{REPORT_PREFIX}{m.run_id}.md", report_markdown(report).encode())
    return report


def report_markdown(report: Mapping) -> str:
    """The comparison table plus the family bar and the sample plan."""
    lines = [markdown(report).rstrip("\n"), "", "## Family bar (0.7)", ""]
    lines.append("| Model | Clip | Tracks at the bar | Shirt numbers at the bar: correct / wrong / labelled |")
    lines.append("| --- | --- | --- | --- |")
    for model, clips in report.get("familyBar", {}).items():
        for clip, fb in clips.items():
            if fb is None:
                lines.append(f"| {model} | {clip} | n/a | n/a |")
                continue
            s = fb["shirtNumbersAtBar"]
            lines.append(f"| {model} | {clip} | {fb['atBar']} of {fb['labelledTracks']} | {s['correct']} / {s['wrong']} / {s['labelled']} |")
    sp = report.get("samplePlan") or {}
    lines.append("")
    lines.append(
        f"- Sample: {sp.get('clips')} clips, {sp.get('labelledFrames')} labelled frames "
        f"(plan {sp.get('plannedClips')} clips, about {sp.get('plannedFrames')} frames)."
        + ("" if sp.get("met") else " **Below the plan: underpowered, no default moves on it.**")
    )
    return "\n".join(lines) + "\n"


def cli(argv: Optional[Sequence[str]] = None) -> int:
    """Run one in-region evaluation from its manifest and print the run id and sample-plan verdict."""
    ap = argparse.ArgumentParser(description="In-region detector evaluation (ACA-850; design, synthetic or licensed adult clips only).")
    ap.add_argument("--manifest", required=True, help="object key of the run manifest, e.g. manifests/<run>.json")
    ap.add_argument("--eval-root", required=True, help="where the evaluation bucket is mounted")
    ap.add_argument("--models-root", required=True, help="where the models bucket is mounted (read-only)")
    ap.add_argument("--workdir", default="/tmp/eval", help="in-memory scratch for one clip at a time")
    a = ap.parse_args(argv)
    rep = run(a.manifest, LocalDirStore(a.eval_root), models_root=a.models_root, workdir=a.workdir)
    print(json.dumps({"runId": rep["run"]["runId"], "samplePlanMet": rep["samplePlan"]["met"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())
