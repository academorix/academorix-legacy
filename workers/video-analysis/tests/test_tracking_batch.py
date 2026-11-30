"""The tracking kind and the match's tracking file in the signed protocol (worker/batch.py, ADR 0080).

Checks: a match whose spec says ``trackingStore`` uploads the tracking file beside its result (the
file first, the result last, as Parquet); without it, only the result; a tracking job needs no
detector weights, refuses an input in the stored video's ``raw/`` prefix before reading anything,
runs only on the Doha CPU job, uploads the rewritten file for a rewrite and only the result for a
recompute, and reports ``tracking_file_refused`` when the file or spec is refused. Every call faked.
"""

from __future__ import annotations

import hashlib
import json

from worker import batch

WEIGHTS = b"fake-weights-bytes"
ENROL = "11" * 32
ATTEMPT_KEY = "22" * 32


def settings(tmp_path, runner="cloudrun") -> batch.Settings:
    return batch.Settings(
        job_id="vjb_1",
        tenant_id="ten_1",
        callback_url="https://api.example.test/video/worker/callback",
        enrol_token_hex=ENROL,
        weights_bucket="weights",
        weights_key="coco/rf-detr-small.pth",
        weights_sha256=hashlib.sha256(WEIGHTS).hexdigest(),
        work_root=str(tmp_path),
        runner=runner,
        weights_store="gcs",
    )


class Service:
    def __init__(self, kind: str, spec: dict, url: str = "https://storage.test/care-files/tenant/file"):
        self.kind, self.spec, self.url = kind, spec, url
        self.calls: list[dict] = []
        self.uploads: list[tuple[str, str, bytes]] = []
        self.downloads = 0

    def post(self, url, body, headers):
        msg = json.loads(body)
        key = ENROL if msg["action"] == "start" else ATTEMPT_KEY
        assert headers["X-Video-Signature"] == batch.sign(key, headers["X-Video-Timestamp"], headers["X-Video-Nonce"], body)
        self.calls.append(msg)
        if msg["action"] == "start":
            return 200, json.dumps(
                {"key": ATTEMPT_KEY, "kind": self.kind, "spec": self.spec, "input": [{"partNumber": 1, "url": self.url, "sizeBytes": 4}]}
            ).encode()
        if msg["action"] == "outputs":
            names = [o["name"] for o in msg["outputs"]]
            return 200, json.dumps({"urls": [{"name": n, "url": f"https://storage.test/put/{n}"} for n in names]}).encode()
        return 200, b'{"ok":true}'

    def download(self, url, dest, expected):
        self.downloads += 1
        dest.write(b"PAR1")
        return 4

    def upload(self, url, path, content_type, headers=None):
        with open(path, "rb") as fh:
            self.uploads.append((url.rsplit("/", 1)[1], content_type, fh.read()))
        return 200

    def actions(self):
        return [c["action"] for c in self.calls]


def make_io(svc: Service, seen: dict, track_code: int = 0, write_tracking: bool = True):
    def fetch_weights(bucket, key, dest):
        seen["weights"] = True
        with open(dest, "wb") as fh:
            fh.write(WEIGHTS)

    def analyse(job, out, weights):
        seen["plain"] = True
        json.dump({"schemaVersion": 1, "gpuSeconds": 1}, open(out, "w"))
        return 0

    def analyse_tracking(job, out, weights, tracking):
        seen["with_tracking"] = json.load(open(job, encoding="utf-8"))
        json.dump({"schemaVersion": 1, "gpuSeconds": 1}, open(out, "w"))
        if write_tracking:
            with open(tracking, "wb") as fh:
                fh.write(b"PAR1-tracking-PAR1")
        return 0

    def track(job, in_path, out, parquet_out):
        seen["track"] = json.load(open(job, encoding="utf-8"))
        seen["track_in"] = open(in_path, "rb").read()
        if track_code:
            return track_code
        spec = seen["track"]
        if spec["op"] == "rewrite":
            with open(parquet_out, "wb") as fh:
                fh.write(b"PAR1-rewritten-PAR1")
        json.dump({"schemaVersion": 1, "kind": "tracking", "op": spec["op"]}, open(out, "w"))
        return 0

    return batch.IO(
        post=svc.post,
        download=svc.download,
        upload=svc.upload,
        fetch_weights=fetch_weights,
        analyse=analyse,
        analyse_tracking=analyse_tracking,
        track=track,
        clock=lambda: 1_794_500_000.0,
        monotonic=lambda: 10.0,
        sleep=lambda s: None,
        log=lambda m: None,
    )


def test_a_match_with_the_tracking_store_uploads_the_file_then_the_result(tmp_path):
    svc, seen = Service("match", {"jobId": "vjb_1", "trackingStore": True}), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen)) == 0
    assert "with_tracking" in seen and "plain" not in seen
    assert [u[0] for u in svc.uploads] == ["tracking.parquet", "result.json"]
    assert svc.uploads[0][1] == "application/vnd.apache.parquet"
    named = sorted(o["name"] for o in svc.calls[1]["outputs"])
    assert named == ["result.json", "tracking.parquet"]
    assert {o["contentType"] for o in svc.calls[1]["outputs"]} == {"application/json", "application/vnd.apache.parquet"}


def test_a_match_without_it_uploads_the_result_only(tmp_path):
    svc, seen = Service("match", {"jobId": "vjb_1"}), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen)) == 0
    assert "plain" in seen and "with_tracking" not in seen
    assert [u[0] for u in svc.uploads] == ["result.json"]


def test_a_match_that_wrote_no_tracking_file_still_uploads_its_result(tmp_path):
    svc, seen = Service("match", {"jobId": "vjb_1", "trackingStore": True}), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen, write_tracking=False)) == 0
    assert [u[0] for u in svc.uploads] == ["result.json"]


def test_a_rewrite_uploads_the_new_file_and_needs_no_weights(tmp_path):
    spec = {"jobId": "vjb_1", "op": "rewrite", "dropTracks": ["t2"]}
    svc, seen = Service("tracking", spec), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen)) == 0
    assert "weights" not in seen
    assert seen["track"] == spec and seen["track_in"] == b"PAR1"
    assert [u[0] for u in svc.uploads] == ["tracking.parquet", "result.json"]
    assert svc.uploads[0][2] == b"PAR1-rewritten-PAR1"
    assert svc.calls[-1]["status"] == "succeeded"


def test_a_recompute_uploads_the_result_only(tmp_path):
    svc, seen = Service("tracking", {"jobId": "vjb_1", "op": "recompute", "keepTracks": ["t1"]}), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen)) == 0
    assert [u[0] for u in svc.uploads] == ["result.json"]


def test_a_tracking_job_never_reads_from_the_raw_prefix(tmp_path):
    svc = Service("tracking", {"jobId": "vjb_1", "op": "recompute", "keepTracks": ["t1"]}, url="https://storage.test/videos/raw/x/y.mp4")
    seen: dict = {}
    assert batch.run(settings(tmp_path), make_io(svc, seen)) == 4
    assert svc.downloads == 0 and "track" not in seen
    assert svc.calls[-1]["errorCode"] == "input_unavailable"


def test_a_tracking_job_runs_on_the_doha_cpu_job_only(tmp_path):
    svc, seen = Service("tracking", {"jobId": "vjb_1", "op": "recompute", "keepTracks": ["t1"]}), {}
    assert batch.run(settings(tmp_path, runner="batch"), make_io(svc, seen)) == 4
    assert svc.downloads == 0 and "track" not in seen
    assert svc.calls[-1]["errorCode"] == "worker_failed"


def test_a_refused_file_or_spec_is_reported(tmp_path):
    for code in (batch.TRACKING_SPEC_REFUSED, batch.TRACKING_FILE_REFUSED):
        svc, seen = Service("tracking", {"jobId": "vjb_1", "op": "recompute", "keepTracks": ["t1"]}), {}
        assert batch.run(settings(tmp_path), make_io(svc, seen, track_code=code)) == 4
        assert svc.uploads == []
        assert svc.calls[-1]["errorCode"] == "tracking_file_refused"
