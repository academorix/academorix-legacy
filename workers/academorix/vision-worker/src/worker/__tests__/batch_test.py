"""The AWS Batch entrypoint (worker/batch.py, ADR 0045) with every network call faked.

Checks: weights hash gate before any video is read, signed calls (the shared test vector the
Encore side checks too; ``start`` with the enrol token only, everything after with the attempt key
``start`` answered), input parts streamed in order with their sizes, the measured GPU seconds,
the result uploaded only through the presigned PUT, failure reported with a stable code, and the
temporary directory gone afterwards whatever happened.
"""

from __future__ import annotations

import hashlib
import json
import os
import signal
import subprocess
import sys
import time
from datetime import datetime, timezone

import pytest

from worker import batch

#: src/ (the import root) and the worker directory (Dockerfiles, requirements) above this __tests__/.
SRC_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WORKER_DIR = os.path.dirname(SRC_DIR)

WEIGHTS = b"fake-weights-bytes"
WEIGHTS_SHA = hashlib.sha256(WEIGHTS).hexdigest()
ENROL = "11" * 32
ATTEMPT_KEY = "22" * 32

# Shared with services/academorix/coaching/video-analysis/worker-auth.test.ts: same inputs, same signature.
VECTOR = {
    "key": "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
    "ts": "1794500000",
    "nonce": "0123456789abcdef0123456789abcdef",
    "body": b'{"v":1,"tenantId":"ten_x","jobId":"vjb_y","action":"start"}',
    "signature": "38cdcbb34bad616ebbd7e5ce4dfac4552cc80b4729c90930046bc88800f05ccc",
}


def test_signature_vector():
    v = VECTOR
    assert batch.sign(v["key"], v["ts"], v["nonce"], v["body"]) == v["signature"]


def settings(tmp_path, **kw) -> batch.Settings:
    base = dict(
        job_id="vjb_1",
        tenant_id="ten_1",
        callback_url="https://api.example.test/video/worker/callback",
        enrol_token_hex=ENROL,
        weights_bucket="weights",
        weights_key="football/v2/weights.pt",
        weights_sha256=WEIGHTS_SHA,
        work_root=str(tmp_path),
    )
    base.update(kw)
    return batch.Settings(**base)


class FakeService:
    """The Encore endpoint: verifies every signature and records the calls."""

    def __init__(
        self, parts=((1, b"abc"), (2, b"defg")), refuse: set[str] = frozenset(), key=ATTEMPT_KEY
    ):
        self.key = key
        self.parts = dict(parts)
        self.calls: list[dict] = []
        self.nonces: set[str] = set()
        self.refuse = refuse
        self.uploaded: dict[str, bytes] = {}

    def post(self, url, body, headers):
        ts, nonce = headers["X-Video-Timestamp"], headers["X-Video-Nonce"]
        msg = json.loads(body)
        # The enrol token signs start and nothing else; the attempt key signs everything after.
        want = ENROL if msg["action"] == "start" else ATTEMPT_KEY
        assert headers["X-Video-Signature"] == batch.sign(want, ts, nonce, body)
        assert nonce not in self.nonces, "a nonce is never reused"
        self.nonces.add(nonce)
        self.calls.append(msg)
        if msg["action"] in self.refuse:
            return 409, b'{"error":"refused"}'
        if msg["action"] == "start":
            return 200, json.dumps(
                {
                    **({"key": self.key} if self.key else {}),
                    "spec": {"jobId": "vjb_1", "durationS": 600, "analysisFps": 5},
                    "input": [
                        {"partNumber": n, "url": f"https://s3.test/part/{n}", "sizeBytes": len(b)}
                        for n, b in sorted(self.parts.items(), reverse=True)
                    ],
                }
            ).encode()
        if msg["action"] == "outputs":
            return 200, b'{"urls":[{"name":"result.json","url":"https://s3.test/put/result"}]}'
        return 200, b'{"ok":true}'

    def download(self, url, dest, expected):
        n = int(url.rsplit("/", 1)[1])
        dest.write(self.parts[n])
        return len(self.parts[n])

    def upload(self, url, path, content_type, headers=None):
        assert url == "https://s3.test/put/result"
        assert headers == {}, "the presigned parts' PUT asks for no extra header"
        with open(path, "rb") as fh:
            self.uploaded[url] = fh.read()
        return 200


def make_io(svc: FakeService, analyse=None, weights=WEIGHTS, seen=None):
    t = {"now": 100.0}

    def fetch_weights(bucket, key, dest):
        with open(dest, "wb") as fh:
            fh.write(weights)

    def default_analyse(job, out, w):
        spec = json.load(open(job, encoding="utf-8"))
        video = open(spec["videoPath"], "rb").read()
        if seen is not None:
            seen.update(spec=spec, video=video, weights=open(w, "rb").read())
        t["now"] += 41.2  # the analysis took 41.2 s
        json.dump({"schemaVersion": 1, "gpuSeconds": 900, "runner": "fake"}, open(out, "w"))
        return 0

    return batch.IO(
        post=svc.post,
        download=svc.download,
        upload=svc.upload,
        fetch_weights=fetch_weights,
        analyse=analyse or default_analyse,
        clock=lambda: 1_794_500_000.0,
        monotonic=lambda: t["now"],
        sleep=lambda s: None,
        log=lambda m: None,
    )


def test_happy_path(tmp_path):
    svc, seen = FakeService(), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen=seen)) == 0
    assert [c["action"] for c in svc.calls] == ["start", "outputs", "complete"]
    # Parts are joined in part order whatever order they were listed in.
    assert seen["video"] == b"abcdefg"
    assert seen["weights"] == WEIGHTS
    assert seen["spec"]["detector"] == "rf-detr"
    result = json.loads(svc.uploaded["https://s3.test/put/result"])
    assert result["gpuSeconds"] == 42 and result["runner"] == "batch"
    assert svc.calls[-1] == {
        "v": 1,
        "tenantId": "ten_1",
        "jobId": "vjb_1",
        "action": "complete",
        "status": "succeeded",
        "gpuSeconds": 42,
    }
    assert os.listdir(tmp_path) == [], "the temporary directory is deleted"


def test_weights_mismatch_stops_before_any_video(tmp_path):
    svc = FakeService()
    io = make_io(svc, weights=b"tampered")
    io.download = lambda *a: pytest.fail("no video is read with the wrong weights")
    assert batch.run(settings(tmp_path), io) == 4
    assert [c["action"] for c in svc.calls] == ["start", "complete"]
    assert svc.calls[-1]["errorCode"] == "weights_mismatch"
    assert os.listdir(tmp_path) == []


def test_a_start_without_an_attempt_key_stops_and_signs_nothing_else(tmp_path):
    svc = FakeService(key=None)
    io = make_io(svc)
    io.download = lambda *a: pytest.fail("no download without an attempt key")
    assert batch.run(settings(tmp_path), io) == 4
    # Not even complete: the enrol token never signs anything but start.
    assert [c["action"] for c in svc.calls] == ["start"]
    assert os.listdir(tmp_path) == []


def test_short_part_fails_and_cleans_up(tmp_path):
    svc = FakeService()
    io = make_io(svc)
    io.download = lambda url, dest, n: n - 1
    assert batch.run(settings(tmp_path), io) == 4
    assert svc.calls[-1]["errorCode"] == "input_size_mismatch"
    assert os.listdir(tmp_path) == []


def test_worker_failure_is_reported(tmp_path):
    svc = FakeService()
    assert batch.run(settings(tmp_path), make_io(svc, analyse=lambda j, o, w: 3)) == 4
    assert [c["action"] for c in svc.calls] == ["start", "complete"]
    assert svc.calls[-1] == {
        "v": 1,
        "tenantId": "ten_1",
        "jobId": "vjb_1",
        "action": "complete",
        "status": "failed",
        "errorCode": "worker_failed",
    }
    assert os.listdir(tmp_path) == []


def test_refused_start_does_not_retry_and_nothing_is_downloaded(tmp_path):
    svc = FakeService(refuse={"start"})
    io = make_io(svc)
    io.download = lambda *a: pytest.fail("no download after a refused start")
    assert batch.run(settings(tmp_path), io) == 4
    # No attempt key: the job can't report (the service's poll settles it from Batch's view).
    assert [c["action"] for c in svc.calls] == ["start"]


def test_server_errors_retry_with_fresh_nonces(tmp_path):
    svc = FakeService()
    real = svc.post
    failures = {"n": 2}

    def flaky(url, body, headers):
        if json.loads(body)["action"] == "start" and failures["n"]:
            failures["n"] -= 1
            real(url, body, headers)  # signature still checked, nonce recorded
            return 503, b""
        return real(url, body, headers)

    io = make_io(svc)
    io.post = flaky
    assert batch.run(settings(tmp_path), io) == 0
    assert [c["action"] for c in svc.calls][:3] == ["start", "start", "start"]


def test_settings_need_https_and_every_value():
    env = {
        "VIDEO_JOB_ID": "vjb_1",
        "VIDEO_TENANT_ID": "ten_1",
        "VIDEO_CALLBACK_URL": "http://insecure.test/cb",
        "VIDEO_ENROL_TOKEN": ENROL,
        "WEIGHTS_BUCKET": "b",
        "WEIGHTS_KEY": "k",
        "WEIGHTS_SHA256": WEIGHTS_SHA,
    }
    with pytest.raises(SystemExit, match="https"):
        batch.Settings.from_env(env)
    with pytest.raises(SystemExit, match="VIDEO_ENROL_TOKEN"):
        batch.Settings.from_env({**env, "VIDEO_ENROL_TOKEN": ""})
    ok = batch.Settings.from_env({**env, "VIDEO_CALLBACK_URL": "https://api.test/cb"})
    assert ok.detector == "rf-detr" and ok.weights_sha256 == WEIGHTS_SHA
    # The generic COCO weights unless another shipped record is named (ADR 0073).
    assert ok.detector_weights == "rfdetr-small-coco"


def test_settings_refuse_weights_that_are_not_shipped():
    env = {
        "VIDEO_JOB_ID": "vjb_1",
        "VIDEO_TENANT_ID": "ten_1",
        "VIDEO_CALLBACK_URL": "https://api.test/cb",
        "VIDEO_ENROL_TOKEN": ENROL,
        "WEIGHTS_BUCKET": "b",
        "WEIGHTS_KEY": "k",
        "WEIGHTS_SHA256": WEIGHTS_SHA,
    }
    named = batch.Settings.from_env({**env, "ACADEMORIX_DETECTOR_WEIGHTS": "rfdetr-small-coco"})
    assert named.detector_weights == "rfdetr-small-coco"
    with pytest.raises(SystemExit, match="not shipped"):
        batch.Settings.from_env({**env, "ACADEMORIX_DETECTOR_WEIGHTS": "rfdetr-small-football-v2"})
    with pytest.raises(SystemExit, match="not in the register"):
        batch.Settings.from_env({**env, "ACADEMORIX_DETECTOR_WEIGHTS": "rfdetr-small-football-v1"})


def test_sigterm_stops_the_analysis_and_deletes_the_work_dir(tmp_path):
    """Batch stops a container with SIGTERM (timeout, TerminateJob, spot): nothing stays behind."""
    svc, started = FakeService(), {}

    def analyse(job, out, w):
        # A real child process, as in production, then Batch's SIGTERM arrives mid-analysis.
        p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
        batch._children.add(p)
        started["p"] = p
        started["dir"] = os.listdir(tmp_path)
        os.kill(os.getpid(), signal.SIGTERM)
        p.wait()  # interrupted by the handler
        return 0

    old = {s: signal.getsignal(s) for s in (signal.SIGTERM, signal.SIGINT)}
    batch.install_stop_handlers()
    try:
        with pytest.raises(SystemExit) as e:
            batch.run(settings(tmp_path), make_io(svc, analyse=analyse))
        # A second SIGTERM can't interrupt the cleanup.
        assert signal.getsignal(signal.SIGTERM) == signal.SIG_IGN
    finally:
        for s, h in old.items():
            signal.signal(s, h)
    assert e.value.code == 128 + signal.SIGTERM
    assert len(started["dir"]) == 1, "the work dir existed while the analysis ran"
    assert started["p"].poll() is not None, "the analysis process was stopped"
    assert os.listdir(tmp_path) == [], "the temporary video and frames are deleted"
    assert not batch._children


def test_the_image_runs_under_an_init_that_forwards_sigterm():
    here = WORKER_DIR
    dockerfile = open(os.path.join(here, "Dockerfile"), encoding="utf-8").read()
    assert 'ENTRYPOINT ["/usr/bin/tini", "--", "academorix-video-batch"]' in dockerfile
    assert " tini " in dockerfile.split("AS runtime", 1)[1].split("COPY --from=build", 1)[0]


# --- the Doha CPU job (Cloud Run in me-central1, ADR 0073) -----------------------------------------

CLOUDRUN_ENV = {
    "VIDEO_JOB_ID": "vjb_1",
    "VIDEO_TENANT_ID": "ten_1",
    "VIDEO_CALLBACK_URL": "https://api.test/cb",
    "VIDEO_ENROL_TOKEN": ENROL,
    "WEIGHTS_BUCKET": "academorix-video-models-prod",
    "WEIGHTS_KEY": "models/rfdetr-small-coco/rf-detr-small.pth",
    "WEIGHTS_SHA256": WEIGHTS_SHA,
    "VIDEO_RUNNER": "cloudrun",
    "WEIGHTS_STORE": "gcs",
}


def test_settings_for_the_cloud_run_job():
    s = batch.Settings.from_env(CLOUDRUN_ENV)
    assert s.runner == "cloudrun" and s.weights_store == "gcs"
    # The AWS Batch defaults are unchanged.
    old = batch.Settings.from_env({k: v for k, v in CLOUDRUN_ENV.items() if k not in ("VIDEO_RUNNER", "WEIGHTS_STORE")})
    assert old.runner == "batch" and old.weights_store == "s3"
    assert batch.io_for(s).fetch_weights is batch.gcs_fetch_weights
    assert batch.io_for(old).fetch_weights is batch.default_fetch_weights


def test_a_cloud_run_job_never_reads_weights_outside_gcs():
    with pytest.raises(SystemExit, match="WEIGHTS_STORE=gcs"):
        batch.Settings.from_env({**CLOUDRUN_ENV, "WEIGHTS_STORE": "s3"})
    with pytest.raises(SystemExit, match="VIDEO_RUNNER"):
        batch.Settings.from_env({**CLOUDRUN_ENV, "VIDEO_RUNNER": "lambda"})
    with pytest.raises(SystemExit, match="WEIGHTS_STORE"):
        batch.Settings.from_env({**CLOUDRUN_ENV, "WEIGHTS_STORE": "ftp"})
    with pytest.raises(SystemExit, match="not a GCS bucket"):
        batch.Settings.from_env({**CLOUDRUN_ENV, "WEIGHTS_BUCKET": "Bad_Bucket/../x"})


def test_an_unknown_detector_backend_stops_the_job_before_any_call():
    with pytest.raises(SystemExit, match="detector backend"):
        batch.Settings.from_env({**CLOUDRUN_ENV, "ACADEMORIX_DETECTOR_BACKEND": "tensorrt"})
    with pytest.raises(SystemExit, match="ACADEMORIX_CPU_THREADS"):
        batch.Settings.from_env({**CLOUDRUN_ENV, "ACADEMORIX_CPU_THREADS": "0"})
    ok = batch.Settings.from_env({**CLOUDRUN_ENV, "ACADEMORIX_DETECTOR_BACKEND": "openvino"})
    assert ok.runner == "cloudrun"


def test_the_cloud_run_result_names_its_runner(tmp_path):
    svc = FakeService()
    assert batch.run(settings(tmp_path, runner="cloudrun", weights_store="gcs"), make_io(svc)) == 0
    result = json.loads(svc.uploaded["https://s3.test/put/result"])
    assert result["runner"] == "cloudrun" and result["gpuSeconds"] == 42
    assert os.listdir(tmp_path) == []


def test_the_analysis_gets_the_backend_and_thread_settings(monkeypatch, tmp_path):
    seen = {}

    class P:
        def wait(self):
            return 0

    def popen(cmd, env, stdout):
        seen.update(env)
        return P()

    monkeypatch.setattr(batch.subprocess, "Popen", popen)
    monkeypatch.setenv("ACADEMORIX_DETECTOR_BACKEND", "onnx")
    monkeypatch.setenv("ACADEMORIX_CPU_THREADS", "8")
    monkeypatch.setenv("SOMETHING_ELSE", "not passed")
    assert batch.default_analyse("job.json", "out.json", "w.bin") == 0
    assert seen["ACADEMORIX_DETECTOR_BACKEND"] == "onnx" and seen["ACADEMORIX_CPU_THREADS"] == "8"
    assert "SOMETHING_ELSE" not in seen


class FakeHttp:
    """The metadata server and the GCS JSON API, recorded."""

    def __init__(self, token="fake-access-token", body=b"weights-bytes"):
        self.token, self.body, self.calls = token, body, []

    def __call__(self, method, url, body, headers, timeout):
        import io

        self.calls.append((method, url, dict(headers)))
        payload = json.dumps({"access_token": self.token}).encode() if "metadata" in url else self.body

        class R(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *a):
                self.close()

        return R(payload)


def test_gcs_weights_come_from_the_metadata_identity(tmp_path):
    http = FakeHttp()
    dest = tmp_path / "w.bin"
    batch.gcs_fetch_weights("academorix-video-models-prod", "models/rfdetr-small-coco/rf-detr-small.pth", str(dest), http=http)
    assert dest.read_bytes() == b"weights-bytes"
    (m1, u1, h1), (m2, u2, h2) = http.calls
    assert u1 == batch.METADATA_TOKEN and h1 == {"Metadata-Flavor": "Google"}
    # The object name is one path segment (slashes escaped); the token goes in the header only.
    assert u2 == (
        "https://storage.googleapis.com/storage/v1/b/academorix-video-models-prod/o/"
        "models%2Frfdetr-small-coco%2Frf-detr-small.pth?alt=media"
    )
    assert h2 == {"Authorization": "Bearer fake-access-token"} and "fake-access-token" not in u2


def test_gcs_weights_refuse_a_bad_location_or_no_token(tmp_path):
    with pytest.raises(ValueError):
        batch.gcs_fetch_weights("x", "k", str(tmp_path / "w"), http=FakeHttp())
    with pytest.raises(ValueError):
        batch.gcs_fetch_weights("academorix-video-models-prod", "/etc/passwd", str(tmp_path / "w"), http=FakeHttp())
    with pytest.raises(ValueError, match="token"):
        batch.gcs_fetch_weights("academorix-video-models-prod", "k", str(tmp_path / "w"), http=FakeHttp(token=""))


def test_a_gcs_failure_is_weights_unavailable(tmp_path):
    svc = FakeService()
    io = make_io(svc)

    def broken(bucket, key, dest):
        raise ValueError("no access token")

    io.fetch_weights = broken
    assert batch.run(settings(tmp_path, runner="cloudrun", weights_store="gcs"), io) == 4
    assert svc.calls[-1]["errorCode"] == "weights_unavailable"


def test_the_cpu_image_runs_under_an_init_without_cuda():
    here = WORKER_DIR
    dockerfile = open(os.path.join(here, "Dockerfile.cpu"), encoding="utf-8").read()
    assert 'ENTRYPOINT ["/usr/bin/tini", "--", "academorix-video-batch"]' in dockerfile
    runtime = dockerfile.split("AS runtime", 1)[1]
    assert " tini " in runtime.split("COPY --from=build", 1)[0]
    # No NVIDIA base, no CUDA wheel: CPU wheels only, and the job's own settings are baked in.
    froms = [line for line in dockerfile.splitlines() if line.startswith("FROM ")]
    assert froms and not any("nvidia" in line or "cuda" in line for line in froms)
    assert "download.pytorch.org/whl/cpu" in dockerfile
    assert "VIDEO_RUNNER=cloudrun" in runtime and "WEIGHTS_STORE=gcs" in runtime
    reqs = open(os.path.join(here, "requirements-cpu.txt"), encoding="utf-8").read()
    pins = [line.split("==")[0] for line in reqs.splitlines() if line and not line.startswith("#")]
    assert "torch==2.15.0+cpu" in reqs and "onnxruntime" in pins
    assert not any("gpu" in p or "cuda" in p or p.startswith("nvidia") for p in pins)


# --- the EU GPU job: one signed URL into RAM scratch (ADR 0073 addendum) -------------------------

GPU_ENV = {
    **CLOUDRUN_ENV,
    "VIDEO_RUNNER": "cloudrun-gpu",
    "VIDEO_SOURCE": "signed-url",
    "VIDEO_SCRATCH_DIR": "/scratch",
}
RAW_URL = "https://storage.googleapis.com/academorix-video-prod/raw/ten-uuid/video/vid?X-Goog-Signature=fake"
#: The face-blurred copy a Doha blur job wrote (ADR 0073 phase B): the GPU job's only input.
BLURRED_URL = (
    "https://storage.googleapis.com/academorix-video-prod/derived/ten-uuid/blur-job-uuid/1/blurred.mp4"
    "?X-Goog-Signature=fake"
)
PUT_URL = (
    "https://storage.googleapis.com/academorix-video-prod/derived/ten-uuid/job-uuid/1/result.json"
    "?X-Goog-Signature=fake"
)
#: What the API signs every Doha output URL with: the writer must send it (create-only).
PUT_HEADERS = {"content-type": "application/json", "x-goog-if-generation-match": "0"}


class GcsService(FakeService):
    """The API for the GPU job: one signed GET of the blurred derived/ copy, a create-only signed PUT
    for the result in derived/."""

    def __init__(self, input_urls=(BLURRED_URL,), put_url=PUT_URL, put_headers=PUT_HEADERS, **kw):
        super().__init__(parts=((1, b"video-bytes"),), **kw)
        self.input_urls, self.put_url, self.put_headers = list(input_urls), put_url, put_headers
        self.downloads: list[str] = []
        self.uploads: list[str] = []
        self.upload_headers: list[dict] = []

    def post(self, url, body, headers):
        status, raw = super().post(url, body, headers)
        msg = json.loads(body)
        if msg["action"] == "start" and status == 200:
            started = json.loads(raw)
            started["input"] = [
                {"partNumber": i + 1, "url": u, "sizeBytes": len(self.parts[1])}
                for i, u in enumerate(self.input_urls)
            ]
            return status, json.dumps(started).encode()
        if msg["action"] == "outputs" and status == 200:
            target = {"name": "result.json", "url": self.put_url, "headers": self.put_headers}
            return 200, json.dumps({"urls": [target]}).encode()
        return status, raw

    def download(self, url, dest, expected):
        self.downloads.append(url)
        dest.write(self.parts[1])
        return len(self.parts[1])

    def upload(self, url, path, content_type, headers=None):
        self.uploads.append(url)
        self.upload_headers.append(dict(headers or {}))
        with open(path, "rb") as fh:
            self.uploaded[url] = fh.read()
        return 200


def gpu_settings(scratch, **kw) -> batch.Settings:
    return settings(
        scratch,
        runner="cloudrun-gpu",
        weights_store="gcs",
        source="signed-url",
        scratch_dir=str(scratch),
        **kw,
    )


def mounted(monkeypatch, path) -> None:
    """Make ``path`` read as a mounted volume, as the GPU job's in-memory ``emptyDir`` at /scratch is."""
    real = os.path.ismount
    monkeypatch.setattr(batch.os.path, "ismount", lambda p: os.path.normpath(str(p)) == str(path) or real(p))


@pytest.fixture
def volume(tmp_path, monkeypatch):
    """A mounted scratch volume with a stale entry, next to a directory that must stay untouched."""
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    (scratch / "stale-from-an-earlier-attempt").write_bytes(b"x")
    (tmp_path / "outside").mkdir()
    mounted(monkeypatch, scratch)
    return tmp_path, scratch


def test_settings_for_the_gpu_job():
    s = batch.Settings.from_env(GPU_ENV)
    assert (s.runner, s.weights_store, s.source, s.scratch_dir) == ("cloudrun-gpu", "gcs", "signed-url", "/scratch")
    # Everything it writes goes to the volume, whatever WORK_ROOT says.
    assert batch.Settings.from_env({**GPU_ENV, "WORK_ROOT": "/work"}).work_root == "/scratch"
    assert batch.io_for(s).fetch_weights is batch.gcs_fetch_weights
    # The CPU job keeps the parts.
    assert batch.Settings.from_env(CLOUDRUN_ENV).source == "parts"


def test_the_gpu_job_refuses_anything_but_a_signed_url_into_ram():
    with pytest.raises(SystemExit, match="signed URL"):
        batch.Settings.from_env({**GPU_ENV, "VIDEO_SOURCE": "parts"})
    with pytest.raises(SystemExit, match="signed URL"):
        batch.Settings.from_env({k: v for k, v in GPU_ENV.items() if k != "VIDEO_SOURCE"})
    with pytest.raises(SystemExit, match="WEIGHTS_STORE=gcs"):
        batch.Settings.from_env({**GPU_ENV, "WEIGHTS_STORE": "s3"})
    with pytest.raises(SystemExit, match="VIDEO_SOURCE"):
        batch.Settings.from_env({**GPU_ENV, "VIDEO_SOURCE": "bucket"})
    for bad in ("", "scratch", "/", "/scratch/../etc", "/scratch/"):
        with pytest.raises(SystemExit, match="VIDEO_SCRATCH_DIR"):
            batch.Settings.from_env({**GPU_ENV, "VIDEO_SCRATCH_DIR": bad})


def test_gpu_job_success_deletes_the_scratch_and_writes_nothing_outside_it(volume, monkeypatch):
    root, scratch = volume
    monkeypatch.delenv("TMPDIR", raising=False)
    svc, seen = GcsService(), {}

    def analyse(job, out, w):
        seen.update(job=job, out=out, weights=w, tmp=os.environ.get("TMPDIR"))
        frames = os.path.join(os.environ["TMPDIR"], "frame-0001.jpg")
        open(frames, "wb").write(b"frame")
        json.dump({"schemaVersion": 1, "gpuSeconds": 1, "runner": "fake"}, open(out, "w"))
        return 0

    assert batch.run(gpu_settings(scratch), make_io(svc, analyse=analyse)) == 0
    # The one signed URL (the blurred copy) was read; everything the job wrote was inside the volume.
    assert svc.downloads == [BLURRED_URL]
    for k in ("job", "out", "weights", "tmp"):
        assert batch.within(str(scratch), seen[k]), k
    # Only the result left, to Doha's job outputs, never to raw/.
    assert svc.uploads == [PUT_URL]
    assert not any("/raw/" in u for u in svc.uploads)
    result = json.loads(svc.uploaded[PUT_URL])
    assert result["runner"] == "cloudrun-gpu"
    # The volume is empty (the stale entry too), nothing was written beside it, TMPDIR is restored.
    assert os.listdir(scratch) == []
    assert sorted(os.listdir(root)) == ["outside", "scratch"] and os.listdir(root / "outside") == []
    assert "TMPDIR" not in os.environ


def test_gpu_job_failure_deletes_the_scratch_too(volume, monkeypatch):
    root, scratch = volume
    monkeypatch.setenv("TMPDIR", "/tmp")
    svc = GcsService()
    assert batch.run(gpu_settings(scratch), make_io(svc, analyse=lambda j, o, w: 3)) == 4
    assert svc.calls[-1]["errorCode"] == "worker_failed"
    assert svc.uploads == []
    assert os.listdir(scratch) == []
    assert sorted(os.listdir(root)) == ["outside", "scratch"]
    assert os.environ["TMPDIR"] == "/tmp"


def test_gpu_job_crash_still_deletes_the_scratch(volume):
    _, scratch = volume

    def crash(job, out, w):
        open(os.path.join(os.path.dirname(job), "partial.bin"), "wb").write(b"half")
        raise RuntimeError("the analysis crashed")

    with pytest.raises(RuntimeError):
        batch.run(gpu_settings(scratch), make_io(GcsService(), analyse=crash))
    assert os.listdir(scratch) == []


@pytest.mark.parametrize(
    "urls",
    [
        (RAW_URL, RAW_URL),
        ("http://storage.googleapis.com/academorix-video-prod/raw/x.mp4",),
        ("https://evil.example/raw/x.mp4",),
        ("https://storage.googleapis.com.evil.example/raw/x.mp4",),
        ("https://user@storage.googleapis.com/academorix-video-prod/raw/x.mp4",),
    ],
)
def test_gpu_job_reads_only_one_signed_cloud_storage_url(volume, urls):
    _, scratch = volume
    svc = GcsService(input_urls=urls)
    assert batch.run(gpu_settings(scratch), make_io(svc)) == 4
    assert svc.downloads == [], "nothing is downloaded"
    assert svc.calls[-1]["errorCode"] == "input_unavailable"
    assert os.listdir(scratch) == []


def test_gpu_job_never_writes_to_the_raw_prefix(volume):
    _, scratch = volume
    svc = GcsService(put_url="https://storage.googleapis.com/academorix-video-prod/raw/ten-uuid/vid.mp4?sig=x")
    assert batch.run(gpu_settings(scratch), make_io(svc)) == 4
    assert svc.uploads == []
    assert svc.calls[-1]["errorCode"] == "upload_failed"
    assert os.listdir(scratch) == []
    assert batch.is_raw_url("https://storage.googleapis.com/b/raw/x") is True
    assert batch.is_raw_url("https://storage.googleapis.com/b/t/video-jobs/j/result.json") is False


def test_gpu_job_without_its_volume_reads_nothing(tmp_path):
    svc = GcsService()
    io = make_io(svc)
    io.download = lambda *a: pytest.fail("no video without the in-memory volume")
    assert batch.run(gpu_settings(tmp_path / "missing"), io) == 4
    assert svc.calls == [], "not even start"


def test_gpu_job_stops_before_start_when_scratch_is_not_a_mounted_volume(tmp_path):
    """A /scratch that is only a directory of the image's disk is refused: the copy would land on disk."""
    plain = tmp_path / "scratch"
    plain.mkdir()
    assert not os.path.ismount(plain)
    svc = GcsService()
    io = make_io(svc)
    io.download = lambda *a: pytest.fail("no video on the image's disk")
    assert batch.run(gpu_settings(plain), io) == 4
    assert svc.calls == [], "not even start: no signed URL is asked for"
    assert os.listdir(plain) == [], "no work directory was made on the disk"


def test_the_scratch_volume_must_be_a_mount_and_never_a_link(tmp_path, monkeypatch):
    vol, plain, link = tmp_path / "vol", tmp_path / "plain", tmp_path / "link"
    vol.mkdir()
    plain.mkdir()
    os.symlink(vol, link)
    mounted(monkeypatch, vol)
    assert batch.is_scratch_volume(str(vol)) is True
    assert batch.is_scratch_volume(str(plain)) is False
    assert batch.is_scratch_volume(str(link)) is False, "a link to a volume is not the volume"
    assert batch.is_scratch_volume(str(tmp_path / "missing")) is False
    assert batch.is_scratch_volume(None) is False
    assert batch.is_scratch_volume("") is False


def test_gpu_job_sigterm_empties_the_scratch_volume(volume, monkeypatch):
    """Cloud Run stops a task with SIGTERM (timeout, cancel): the transient copy and frames still go."""
    root, scratch = volume
    monkeypatch.setenv("TMPDIR", "/tmp")
    svc, seen = GcsService(), {}

    def analyse(job, out, w):
        # Frames in the volume, a real child process as in production, then the SIGTERM mid-analysis.
        open(os.path.join(os.environ["TMPDIR"], "frame-0001.jpg"), "wb").write(b"frame")
        p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
        batch._children.add(p)
        seen.update(p=p, entries=sorted(os.listdir(scratch)), video=os.path.join(os.path.dirname(job), "input.video"))
        os.kill(os.getpid(), signal.SIGTERM)
        p.wait()  # interrupted by the handler
        return 0

    old = {s: signal.getsignal(s) for s in (signal.SIGTERM, signal.SIGINT)}
    batch.install_stop_handlers()
    try:
        with pytest.raises(SystemExit) as e:
            batch.run(gpu_settings(scratch), make_io(svc, analyse=analyse))
    finally:
        for s, h in old.items():
            signal.signal(s, h)
    assert e.value.code == 128 + signal.SIGTERM
    # While it ran, the video copy was in the volume (beside the stale entry); afterwards nothing is.
    assert len(seen["entries"]) == 2
    assert batch.within(str(scratch), seen["video"])
    assert seen["p"].poll() is not None, "the analysis process was stopped"
    assert os.listdir(scratch) == [], "the transient video, its frames and the stale entry are deleted"
    assert sorted(os.listdir(root)) == ["outside", "scratch"] and os.listdir(root / "outside") == []
    assert svc.uploads == [], "nothing left the volume"
    assert os.environ["TMPDIR"] == "/tmp"
    assert not batch._children


def test_clear_scratch_empties_the_volume_without_following_links(tmp_path):
    scratch, keep = tmp_path / "scratch", tmp_path / "keep"
    scratch.mkdir()
    keep.mkdir()
    (keep / "precious").write_bytes(b"p")
    (scratch / "a").mkdir()
    (scratch / "a" / "frame.jpg").write_bytes(b"f")
    (scratch / "video").write_bytes(b"v")
    os.symlink(keep, scratch / "link")
    batch.clear_scratch(str(scratch))
    assert os.listdir(scratch) == []
    assert (keep / "precious").read_bytes() == b"p", "a link is removed, never followed"
    batch.clear_scratch(None)
    batch.clear_scratch(str(tmp_path / "nope"))


# --- ADR 0073 phase B: the GPU job reads only the blurred derived/ copy; create-only signed PUTs -----


def test_derived_urls_are_the_bucket_then_derived_never_raw():
    assert batch.is_derived_url(BLURRED_URL) is True
    assert batch.is_derived_url(PUT_URL) is True
    for url in (
        RAW_URL,
        "https://storage.googleapis.com/b/derived",
        "https://storage.googleapis.com/derived/x/y",  # no bucket before derived
        "https://storage.googleapis.com/b/x/derived/y",
        "https://storage.googleapis.com/b/derived/t/j/1/../../../raw/t/video/v",
        "https://storage.googleapis.com/b/derived/t/raw/1/blurred.mp4",
        "https://storage.googleapis.com/b/derived%2F..%2Fraw/t/video/v",
        "https://storage.googleapis.com/academorix-care-files/t/video-jobs/j/result.json",
    ):
        assert batch.is_derived_url(url) is False, url


def test_gpu_job_refuses_the_original_and_reads_nothing(volume):
    """Even a signed URL the API would mint: anything but the blurred copy in derived/ is refused."""
    _, scratch = volume
    svc = GcsService(input_urls=(RAW_URL,))
    assert batch.run(gpu_settings(scratch), make_io(svc)) == 4
    assert svc.downloads == [], "the original is never downloaded outside Doha"
    assert svc.calls[-1]["errorCode"] == "input_unavailable"
    assert os.listdir(scratch) == []


def test_gpu_job_sends_the_create_only_header_the_api_signed(volume):
    _, scratch = volume
    svc = GcsService()
    assert batch.run(gpu_settings(scratch), make_io(svc)) == 0
    assert svc.downloads == [BLURRED_URL]
    assert svc.uploads == [PUT_URL]
    assert svc.upload_headers == [{"x-goog-if-generation-match": "0"}]


@pytest.mark.parametrize(
    "put_url,put_headers",
    [
        # Not Doha's derived/ prefix (the care-files layout, another bucket path).
        ("https://storage.googleapis.com/academorix-care-files/t/video-jobs/j/result.json?sig=x", PUT_HEADERS),
        # A header the worker must not send, a precondition that would overwrite, another type.
        (PUT_URL, {**PUT_HEADERS, "x-goog-acl": "public-read"}),
        (PUT_URL, {"content-type": "application/json", "x-goog-if-generation-match": "7"}),
        (PUT_URL, {"content-type": "text/html", "x-goog-if-generation-match": "0"}),
        (PUT_URL, ["x-goog-if-generation-match"]),
    ],
)
def test_gpu_job_refuses_an_output_url_it_cannot_vouch_for(volume, put_url, put_headers):
    _, scratch = volume
    svc = GcsService(put_url=put_url, put_headers=put_headers)
    assert batch.run(gpu_settings(scratch), make_io(svc)) == 4
    assert svc.uploads == []
    assert svc.calls[-1]["errorCode"] == "upload_failed"
    assert os.listdir(scratch) == []


def test_the_parts_job_never_writes_to_a_raw_path_either(tmp_path):
    class RawPut(FakeService):
        def post(self, url, body, headers):
            status, raw = super().post(url, body, headers)
            if json.loads(body)["action"] == "outputs":
                return 200, json.dumps({"urls": [{"name": "result.json", "url": RAW_URL}]}).encode()
            return status, raw

    svc = RawPut()
    io = make_io(svc)
    io.upload = lambda *a, **k: pytest.fail("never a PUT to raw/")
    assert batch.run(settings(tmp_path), io) == 4
    assert svc.calls[-1]["errorCode"] == "upload_failed"


# --- the Doha face-blur pass (job kind "blur") ---------------------------------------------------

BLUR_SPEC = {
    "blur": {
        "version": "face-blur-1",
        "params": {
            "mode": "head",
            "headShare": 0.32,
            "padRatio": 0.25,
            "minScore": 0.2,
            "sampleMs": 200,
            "holdMs": 400,
            "blockPx": 12,
            "audio": "drop",
        },
        "paramsSha256": "58e0e9ed39c94a3530807d2d2d4e6e7ca9cbe801f67ecb9dbfffa2853c92afd4",
    }
}


class BlurService(FakeService):
    """The API for a blur job on the Doha CPU job: kind blur, its spec, and two output URLs."""

    def __init__(self, **kw):
        super().__init__(**kw)
        self.puts: list[tuple[str, str, dict]] = []

    def post(self, url, body, headers):
        status, raw = super().post(url, body, headers)
        msg = json.loads(body)
        if msg["action"] == "start" and status == 200:
            started = json.loads(raw)
            started.update(kind="blur", spec=BLUR_SPEC)
            return 200, json.dumps(started).encode()
        if msg["action"] == "outputs" and status == 200:
            names = [o["name"] for o in msg["outputs"]]
            urls = [{"name": n, "url": f"https://s3.test/put/{n}"} for n in names]
            return 200, json.dumps({"urls": urls}).encode()
        return status, raw

    def upload(self, url, path, content_type, headers=None):
        with open(path, "rb") as fh:
            self.uploaded[url] = fh.read()
        self.puts.append((url.rsplit("/", 1)[1], content_type, dict(headers or {})))
        return 200


def blur_io(svc, code=0, seen=None):
    io = make_io(svc)

    def blur(spec_path, video, out_video, out_path, weights):
        if seen is not None:
            seen.update(spec=json.load(open(spec_path, encoding="utf-8")), video=open(video, "rb").read())
            seen["weights"] = open(weights, "rb").read()
            seen["dirs"] = {os.path.dirname(p) for p in (spec_path, video, out_video, out_path)}
        if code:
            return code
        open(out_video, "wb").write(b"blurred-bytes")
        json.dump({"schemaVersion": 1, "blur": {"version": "face-blur-1"}}, open(out_path, "w"))
        return 0

    io.blur = blur
    return io


def test_a_blur_job_runs_on_the_cpu_job_and_uploads_the_copy_then_the_result(tmp_path):
    svc, seen = BlurService(), {}
    s = settings(tmp_path, runner="cloudrun", weights_store="gcs")
    assert batch.run(s, blur_io(svc, seen=seen)) == 0
    # The original's parts, in order, and the shipped weights; the spec is the versioned blur spec.
    assert seen["video"] == b"abcdefg"
    assert seen["weights"] == WEIGHTS
    assert seen["spec"] == BLUR_SPEC
    assert len(seen["dirs"]) == 1, "everything inside the one work directory"
    outputs = [c for c in svc.calls if c["action"] == "outputs"][0]["outputs"]
    assert {o["name"]: o["contentType"] for o in outputs} == {
        "result.json": "application/json",
        "blurred.mp4": "video/mp4",
    }
    # The copy first, the result last (the service loads the result only once the copy is up).
    assert [p[0] for p in svc.puts] == ["blurred.mp4", "result.json"]
    assert svc.uploaded["https://s3.test/put/blurred.mp4"] == b"blurred-bytes"
    result = json.loads(svc.uploaded["https://s3.test/put/result.json"])
    assert result["runner"] == "cloudrun" and result["blur"] == {"version": "face-blur-1"}
    assert svc.calls[-1] == {**svc.calls[-1], "action": "complete", "status": "succeeded"}
    assert os.listdir(tmp_path) == []


def test_a_blur_job_never_runs_outside_the_doha_cpu_job(tmp_path, monkeypatch):
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    mounted(monkeypatch, scratch)
    svc = BlurService()
    io = blur_io(svc)
    io.download = lambda *a: pytest.fail("no video read")
    io.fetch_weights = lambda *a: pytest.fail("no weights read")
    for s in (settings(tmp_path, runner="batch"), gpu_settings(scratch)):
        svc.calls.clear()
        assert batch.run(s, io) == 4
        assert svc.calls[-1]["errorCode"] == "worker_failed"


def test_a_blur_spec_the_worker_does_not_know_stops_with_its_code(tmp_path):
    svc = BlurService()
    s = settings(tmp_path, runner="cloudrun", weights_store="gcs")
    assert batch.run(s, blur_io(svc, code=batch.BLUR_SPEC_REFUSED)) == 4
    assert svc.calls[-1]["errorCode"] == "blur_version_unknown"
    assert "blur_version_unknown" in batch.ERROR_CODES
    assert not any(c["action"] == "outputs" for c in svc.calls)


def test_the_cpu_job_works_in_its_in_memory_volume_when_it_has_one(tmp_path, monkeypatch):
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    (scratch / "stale").write_bytes(b"x")
    mounted(monkeypatch, scratch)
    env = {**CLOUDRUN_ENV, "VIDEO_SCRATCH_DIR": str(scratch)}
    s = batch.Settings.from_env(env)
    assert (s.source, s.scratch_dir, s.work_root) == ("parts", str(scratch), str(scratch))
    svc, seen = BlurService(), {}
    assert batch.run(s, blur_io(svc, seen=seen)) == 0
    assert all(d.startswith(str(scratch)) for d in seen["dirs"])
    assert os.listdir(scratch) == [], "the volume is emptied, the stale entry too"


def test_the_cpu_job_refuses_a_scratch_dir_that_is_not_a_mounted_volume(tmp_path):
    plain = tmp_path / "scratch"
    plain.mkdir()
    s = batch.Settings.from_env({**CLOUDRUN_ENV, "VIDEO_SCRATCH_DIR": str(plain)})
    svc = BlurService()
    assert batch.run(s, blur_io(svc)) == 4
    assert svc.calls == [], "not even start: the copy would land on the image's disk"
    with pytest.raises(SystemExit, match="VIDEO_SCRATCH_DIR"):
        batch.Settings.from_env({**CLOUDRUN_ENV, "VIDEO_SCRATCH_DIR": "relative"})


# --- V4: no long-lived link (refresh before and after a transfer), bounded shutdown ---------------

NOW = 1_794_500_000.0  # make_io's clock


def iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, tz=timezone.utc).isoformat().replace("+00:00", "Z")


class ExpiringService(FakeService):
    """Links that expire: ``start`` answers read links living ``start_ttl`` seconds; ``input`` and
    ``outputs`` answer fresh ones (each answer a new generation ``g``), ``outputs`` living ``out_ttl``."""

    def __init__(self, start_ttl=900.0, out_ttl=900.0, fail_downloads=(), upload_status=None, bad_refresh=False):
        super().__init__()
        self.start_ttl, self.out_ttl, self.bad_refresh = start_ttl, out_ttl, bad_refresh
        self.gen = 0
        self.fail_downloads = set(fail_downloads)
        self.upload_status = dict(upload_status or {})
        self.downloads: list[str] = []
        self.puts: list[str] = []

    def part_links(self, grow: int = 0):
        return [
            {"partNumber": n, "url": f"https://s3.test/part/{n}?g={self.gen}", "sizeBytes": len(b) + grow}
            for n, b in sorted(self.parts.items())
        ]

    def post(self, url, body, headers):
        status, raw = super().post(url, body, headers)  # checks the signature, records the call
        msg = json.loads(body)
        if status != 200:
            return status, raw
        if msg["action"] == "start":
            started = {**json.loads(raw), "input": self.part_links(), "expiresAt": iso(NOW + self.start_ttl)}
            return 200, json.dumps(started).encode()
        if msg["action"] == "input":
            self.gen += 1
            fresh = {"input": self.part_links(1 if self.bad_refresh else 0), "expiresAt": iso(NOW + 900)}
            return 200, json.dumps(fresh).encode()
        if msg["action"] == "outputs":
            self.gen += 1
            urls = [{"name": o["name"], "url": f"https://s3.test/put/{o['name']}?g={self.gen}"} for o in msg["outputs"]]
            return 200, json.dumps({"urls": urls, "expiresAt": iso(NOW + self.out_ttl)}).encode()
        return status, raw

    def download(self, url, dest, expected):
        self.downloads.append(url)
        if url in self.fail_downloads:
            self.fail_downloads.discard(url)
            dest.write(b"xx")  # half a part, then the link is refused
            raise OSError("link expired")
        n = int(url.split("?", 1)[0].rsplit("/", 1)[1])
        dest.write(self.parts[n])
        return len(self.parts[n])

    def upload(self, url, path, content_type, headers=None):
        self.puts.append(url)
        if url in self.upload_status:
            return self.upload_status.pop(url)
        with open(path, "rb") as fh:
            self.uploaded[url.split("?", 1)[0]] = fh.read()
        return 200


def actions(svc: FakeService) -> list[str]:
    return [c["action"] for c in svc.calls]


def test_every_link_from_the_service_is_short_lived_on_its_side():
    """The worker asks again when its links expire within the margin; an unknown expiry is not
    refreshed ahead (only on failure)."""
    io = make_io(FakeService())
    assert batch.expiring(io, NOW + batch.REFRESH_MARGIN_S - 1)
    assert not batch.expiring(io, NOW + batch.REFRESH_MARGIN_S + 1)
    assert not batch.expiring(io, None)
    assert batch.expires_at(iso(NOW + 900)) == NOW + 900
    assert batch.expires_at("not a time") is None and batch.expires_at(None) is None


def test_read_links_about_to_expire_are_refreshed_before_the_next_part(tmp_path):
    svc, seen = ExpiringService(start_ttl=30), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen=seen)) == 0
    # One refresh before the first part; the fresh links last, so none after.
    assert actions(svc) == ["start", "input", "outputs", "complete"]
    assert svc.downloads == ["https://s3.test/part/1?g=1", "https://s3.test/part/2?g=1"]
    assert seen["video"] == b"abcdefg"
    assert os.listdir(tmp_path) == []


def test_a_part_whose_link_failed_is_read_again_once_with_fresh_links_from_its_start(tmp_path):
    svc, seen = ExpiringService(fail_downloads={"https://s3.test/part/2?g=0"}), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen=seen)) == 0
    assert actions(svc) == ["start", "input", "outputs", "complete"]
    assert svc.downloads == [
        "https://s3.test/part/1?g=0",
        "https://s3.test/part/2?g=0",
        "https://s3.test/part/2?g=1",
    ]
    # The half-written part was rewritten, not appended to.
    assert seen["video"] == b"abcdefg"


def test_a_refresh_that_names_other_parts_reads_nothing_more(tmp_path):
    svc = ExpiringService(start_ttl=30, bad_refresh=True)
    assert batch.run(settings(tmp_path), make_io(svc)) == 4
    assert svc.downloads == []
    last = svc.calls[-1]
    assert (last["action"], last["status"], last["errorCode"]) == ("complete", "failed", "input_unavailable")
    assert os.listdir(tmp_path) == []


def test_a_refused_refresh_stops_the_job_as_input_unavailable(tmp_path):
    svc = ExpiringService(start_ttl=30)
    svc.refuse = {"input"}
    assert batch.run(settings(tmp_path), make_io(svc)) == 4
    assert svc.downloads == []
    assert svc.calls[-1]["errorCode"] == "input_unavailable"


def test_a_gpu_refresh_must_still_be_the_blurred_derived_copy(volume):
    """Signed-url mode: the refreshed link passes the same checks as the first (never raw/)."""
    _root, scratch = volume

    class GpuExpiring(GcsService):
        def post(self, url, body, headers):
            status, raw = super().post(url, body, headers)
            msg = json.loads(body)
            if msg["action"] == "start" and status == 200:
                return 200, json.dumps({**json.loads(raw), "expiresAt": iso(NOW + 30)}).encode()
            if msg["action"] == "input" and status == 200:
                original = BLURRED_URL.replace("/derived/", "/raw/")
                fresh = [{"partNumber": 1, "url": original, "sizeBytes": len(self.parts[1])}]
                return 200, json.dumps({"input": fresh, "expiresAt": iso(NOW + 900)}).encode()
            return status, raw

    svc = GpuExpiring()
    assert batch.run(gpu_settings(scratch), make_io(svc)) == 4
    assert svc.downloads == []
    assert svc.calls[-1]["errorCode"] == "input_unavailable"
    assert os.listdir(scratch) == []


def test_upload_links_about_to_expire_are_asked_again_for_the_files_still_to_go(tmp_path):
    svc = ExpiringService(out_ttl=30)
    assert batch.run(settings(tmp_path), make_io(svc)) == 0
    assert actions(svc) == ["start", "outputs", "outputs", "complete"]
    assert svc.puts == ["https://s3.test/put/result.json?g=2"]
    assert json.loads(svc.uploaded["https://s3.test/put/result.json"])["runner"] == "batch"


@pytest.mark.parametrize("refused", batch.LINK_REFUSED)
def test_an_upload_refused_for_its_link_is_retried_once_with_a_fresh_link(tmp_path, refused):
    svc = ExpiringService(upload_status={"https://s3.test/put/result.json?g=1": refused})
    assert batch.run(settings(tmp_path), make_io(svc)) == 0
    assert svc.puts == ["https://s3.test/put/result.json?g=1", "https://s3.test/put/result.json?g=2"]
    assert actions(svc) == ["start", "outputs", "outputs", "complete"]


def test_an_upload_that_fails_otherwise_or_twice_stops_the_job(tmp_path):
    svc = ExpiringService(upload_status={"https://s3.test/put/result.json?g=1": 500})
    assert batch.run(settings(tmp_path), make_io(svc)) == 4
    assert actions(svc) == ["start", "outputs", "complete"]
    assert svc.calls[-1]["errorCode"] == "upload_failed"
    twice = ExpiringService(
        upload_status={"https://s3.test/put/result.json?g=1": 403, "https://s3.test/put/result.json?g=2": 403}
    )
    assert batch.run(settings(tmp_path), make_io(twice)) == 4
    assert twice.calls[-1]["errorCode"] == "upload_failed"


#: A job process as the image runs it: stop handlers installed, an analysis child that IGNORES
#: SIGTERM (only SIGKILL stops it), then waiting; ``hang`` makes the cleanup never end.
STOP_SCRIPT = r"""
import subprocess, sys, time
from worker import batch
batch.install_stop_handlers()
child = subprocess.Popen(
    [sys.executable, "-c", "import signal, time; signal.signal(signal.SIGTERM, signal.SIG_IGN); print('up', flush=True); time.sleep(120)"],
    stdout=subprocess.PIPE,
)
batch._children.add(child)
child.stdout.readline()
print(child.pid, flush=True)
try:
    time.sleep(120)
finally:
    batch._cleaning = True
    if sys.argv[1] == "hang":
        time.sleep(120)
    batch._cleaning = False
    batch._disarm_hard_exit()
"""
#: The import root: ``from worker import batch`` resolves from here (the child runs with this cwd).
WORKER_ROOT = SRC_DIR


@pytest.mark.parametrize("mode", ["clean", "hang"])
def test_sigterm_ends_the_job_within_ten_seconds_whatever_hangs(mode):
    """Cloud Run / Batch send SIGTERM, then SIGKILL: the job is gone within 10 s, bounded, even with
    an analysis process that ignores SIGTERM and (``hang``) a cleanup that never ends."""
    p = subprocess.Popen(
        [sys.executable, "-c", STOP_SCRIPT, mode],
        cwd=WORKER_ROOT,
        stdout=subprocess.PIPE,
        text=True,
        env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
    )
    try:
        child_pid = int(p.stdout.readline())
        t0 = time.monotonic()
        p.send_signal(signal.SIGTERM)
        code = p.wait(timeout=30)
        elapsed = time.monotonic() - t0
    finally:
        if p.poll() is None:
            p.kill()
        p.stdout.close()
    assert elapsed < batch.STOP_BUDGET_S
    assert code == 128 + signal.SIGTERM
    # The analysis process that ignored SIGTERM was killed with the job.
    with pytest.raises(ProcessLookupError):
        os.kill(child_pid, 0)


def test_stopping_the_analysis_is_bounded_in_all_not_per_process():
    stubborn = [
        subprocess.Popen(
            [sys.executable, "-c", "import signal, time; signal.signal(signal.SIGTERM, signal.SIG_IGN); print('up', flush=True); time.sleep(60)"],
            stdout=subprocess.PIPE,
        )
        for _ in range(3)
    ]
    for p in stubborn:
        p.stdout.readline()
        p.stdout.close()
        batch._children.add(p)
    t0 = time.monotonic()
    batch._stop_children(grace=1.0)
    # One grace for all three (then SIGKILL), never one grace each.
    assert time.monotonic() - t0 < 2.5
    assert all(p.poll() is not None for p in stubborn)
    assert not batch._children


def test_the_stop_timer_is_disarmed_once_the_cleanup_is_done(tmp_path):
    batch._arm_hard_exit(143, after=60.0)
    assert batch._hard_exit is not None
    # run's cleanup disarms it, success or failure.
    assert batch.run(settings(tmp_path), make_io(FakeService())) == 0
    assert batch._hard_exit is None

