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

import pytest

from worker import batch

WEIGHTS = b"fake-weights-bytes"
WEIGHTS_SHA = hashlib.sha256(WEIGHTS).hexdigest()
ENROL = "11" * 32
ATTEMPT_KEY = "22" * 32

# Shared with services/coaching/video-analysis/worker-auth.test.ts: same inputs, same signature.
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

    def upload(self, url, path, content_type):
        assert url == "https://s3.test/put/result"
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
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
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
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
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
