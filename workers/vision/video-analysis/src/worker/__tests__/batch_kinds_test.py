"""The kinds of work the Doha CPU job runs (worker/batch.py, ADR 0073 decision 13), every call faked.

Checks: a highlight cut re-runs the analysis for the boxes and stops with ``tracks_mismatch`` when
the re-run's tracks are not the stored ones (before any clip is cut); otherwise it cuts, uploads
one MP4 per clip and reel the cut names (clips first, the result last) and nothing else; a skills
clip needs no detector weights and reports ``engine_not_configured`` while its pose engine is not
on the image; an unknown kind stops; the boxes the analysis leaves for the clip step blur every
person the run did not keep. No video of anyone: bytes and synthetic boxes only.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

from worker import batch
from worker.clips import TrackBoxes, boxes_for_run
from worker.detectors.base import Detection, Frame
from worker.main import cli, run_job
from worker.stages.track import Observation, RawTrack

SPEC = json.loads((Path(__file__).parent / "fixtures" / "job-spec-v1.json").read_text(encoding="utf-8"))

WEIGHTS = b"fake-weights-bytes"
ENROL = "11" * 32
ATTEMPT_KEY = "22" * 32

CUT = {
    "schemaVersion": 1,
    "jobId": "vhr_0000000000000000000000000a",
    "objectKey": "k",
    "blur": {"mode": "box", "padRatio": 0.15, "wholePictureWithoutBoxes": True},
    "reels": [
        {
            "reelId": "vhr_0000000000000000000000000a",
            "featuredTrackId": "t1",
            "keepTrackIds": ["t1"],
            "clips": [
                {"clipId": "vhc_0000000000000000000000000b", "kind": "goal", "startMs": 0, "endMs": 6000},
                {"clipId": "vhc_0000000000000000000000000c", "kind": "shot", "startMs": 9000, "endMs": 15000},
            ],
        }
    ],
}
EXPECT = [{"trackId": "t1", "avgXM": 30.0, "avgYM": 20.0}, {"trackId": "t2", "avgXM": 10.0, "avgYM": 5.0}]
ANALYSIS = {"analysisFps": 5, "pitch": {"lengthM": 60, "widthM": 40}}


def settings(tmp_path) -> batch.Settings:
    return batch.Settings(
        job_id="vjb_1",
        tenant_id="ten_1",
        callback_url="https://api.example.test/video/worker/callback",
        enrol_token_hex=ENROL,
        weights_bucket="weights",
        weights_key="coco/rf-detr-small.pth",
        weights_sha256=hashlib.sha256(WEIGHTS).hexdigest(),
        work_root=str(tmp_path),
        runner="cloudrun",
        weights_store="gcs",
    )


class Service:
    """The Encore endpoint for one kind: answers start with the kind and spec, records the rest."""

    def __init__(self, kind: str, spec: dict):
        self.kind, self.spec = kind, spec
        self.calls: list[dict] = []
        self.uploads: list[tuple[str, str, bytes]] = []

    def post(self, url, body, headers):
        msg = json.loads(body)
        key = ENROL if msg["action"] == "start" else ATTEMPT_KEY
        ts, nonce = headers["X-Video-Timestamp"], headers["X-Video-Nonce"]
        assert headers["X-Video-Signature"] == batch.sign(key, ts, nonce, body)
        self.calls.append(msg)
        if msg["action"] == "start":
            return 200, json.dumps(
                {
                    "key": ATTEMPT_KEY,
                    "kind": self.kind,
                    "spec": self.spec,
                    "input": [{"partNumber": 1, "url": "https://gcs.test/in/1", "sizeBytes": 4}],
                }
            ).encode()
        if msg["action"] == "outputs":
            names = [o["name"] for o in msg["outputs"]]
            return 200, json.dumps({"urls": [{"name": n, "url": f"https://gcs.test/put/{n}"} for n in names]}).encode()
        return 200, b'{"ok":true}'

    def download(self, url, dest, expected):
        dest.write(b"\0\0\0\0")
        return 4

    def upload(self, url, path, content_type, headers=None):
        with open(path, "rb") as fh:
            self.uploads.append((url.rsplit("/", 1)[1], content_type, fh.read()))
        return 200

    def actions(self):
        return [c["action"] for c in self.calls]


def make_io(svc: Service, *, tracks=EXPECT, cut_code=0, score_code=0, seen=None):
    seen = {} if seen is None else seen
    t = {"now": 10.0}

    def fetch_weights(bucket, key, dest):
        seen["weights"] = True
        with open(dest, "wb") as fh:
            fh.write(WEIGHTS)

    def analyse_boxes(job, out, weights, boxes):
        seen["analysis"] = json.load(open(job, encoding="utf-8"))
        json.dump({"schemaVersion": 1, "tracks": tracks}, open(out, "w"))
        json.dump({"width": 64, "height": 36, "sampleMs": 200, "moments": []}, open(boxes, "w"))
        t["now"] += 100
        return 0

    def cut(cut_path, video, boxes, out_dir, out):
        seen["cut"] = json.load(open(cut_path, encoding="utf-8"))
        for r in seen["cut"]["reels"]:
            for i in [r["reelId"], *[c["clipId"] for c in r["clips"]]]:
                with open(os.path.join(out_dir, f"{i}.mp4"), "wb") as fh:
                    fh.write(b"mp4:" + i.encode())
        json.dump({"schemaVersion": 1, "runner": "batch", "gpuSeconds": 3, "reels": []}, open(out, "w"))
        t["now"] += 20
        return cut_code

    def score(job, out):
        seen["skills"] = json.load(open(job, encoding="utf-8"))
        if score_code == 0:
            json.dump({"schemaVersion": 1, "gpuSeconds": 1}, open(out, "w"))
        return score_code

    def analyse(job, out, weights):
        raise AssertionError("a clip job or a skills clip never runs the plain analysis")

    return batch.IO(
        post=svc.post,
        download=svc.download,
        upload=svc.upload,
        fetch_weights=fetch_weights,
        analyse=analyse,
        analyse_boxes=analyse_boxes,
        cut=cut,
        score=score,
        clock=lambda: 1_794_500_000.0,
        monotonic=lambda: t["now"],
        sleep=lambda s: None,
        log=lambda m: None,
    )


def test_a_highlight_cut_uploads_its_clips_and_reel_then_the_result(tmp_path):
    svc, seen = Service("highlights", {"cut": CUT, "analysis": ANALYSIS, "expectTracks": EXPECT}), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen=seen)) == 0
    assert svc.actions() == ["start", "outputs", "complete"]
    # The re-run gets the stored analysis spec, the staged video and the real detector.
    assert seen["analysis"]["analysisFps"] == 5 and seen["analysis"]["detector"] == "rf-detr"
    assert seen["cut"] == CUT
    named = [o["name"] for o in svc.calls[1]["outputs"]]
    assert sorted(named) == sorted(
        [
            "result.json",
            "vhr_0000000000000000000000000a.mp4",
            "vhc_0000000000000000000000000b.mp4",
            "vhc_0000000000000000000000000c.mp4",
        ]
    )
    # Clips first, the result last (the service loads the result once every file is up).
    assert [u[0] for u in svc.uploads][-1] == "result.json"
    assert {u[1] for u in svc.uploads[:-1]} == {"video/mp4"}
    result = json.loads(svc.uploads[-1][2])
    assert result["runner"] == "cloudrun" and result["gpuSeconds"] == 120
    assert svc.calls[-1]["status"] == "succeeded"
    assert os.listdir(tmp_path) == []


def test_a_re_run_with_other_tracks_stops_before_any_clip_is_cut(tmp_path):
    for tracks in (
        [EXPECT[0]],  # a track missing
        [*EXPECT, {"trackId": "t3", "avgXM": 1.0, "avgYM": 1.0}],  # a track more
        [EXPECT[0], {**EXPECT[1], "avgXM": 12.0}],  # a track moved 2 m
    ):
        svc, seen = Service("highlights", {"cut": CUT, "analysis": ANALYSIS, "expectTracks": EXPECT}), {}
        assert batch.run(settings(tmp_path), make_io(svc, tracks=tracks, seen=seen)) == 4
        assert "cut" not in seen
        assert svc.actions() == ["start", "complete"]
        assert svc.calls[-1] == {
            "v": 1,
            "tenantId": "ten_1",
            "jobId": "vjb_1",
            "action": "complete",
            "status": "failed",
            "errorCode": "tracks_mismatch",
        }
        assert svc.uploads == []
        assert os.listdir(tmp_path) == []


def test_a_trial_cut_checks_track_ids_only_when_no_position_is_stored(tmp_path):
    ids_only = [{"trackId": "t1"}, {"trackId": "t2"}]
    svc = Service("trial_clips", {"cut": CUT, "analysis": ANALYSIS, "expectTracks": ids_only, "sessionId": "vts_x"})
    assert batch.run(settings(tmp_path), make_io(svc)) == 0
    assert svc.calls[-1]["status"] == "succeeded"


def test_a_cut_that_leaves_a_named_file_out_is_refused(tmp_path):
    svc = Service("highlights", {"cut": CUT, "analysis": ANALYSIS, "expectTracks": EXPECT})
    io = make_io(svc)
    real_cut = io.cut

    def cut_missing_one(cut_path, video, boxes, out_dir, out):
        code = real_cut(cut_path, video, boxes, out_dir, out)
        os.remove(os.path.join(out_dir, "vhc_0000000000000000000000000c.mp4"))
        return code

    io.cut = cut_missing_one
    assert batch.run(settings(tmp_path), io) == 4
    assert svc.calls[-1]["errorCode"] == "result_invalid"
    assert svc.uploads == []


def test_a_skills_clip_needs_no_detector_weights_and_says_when_its_engine_is_missing(tmp_path):
    spec = {"attemptId": "ska_1", "objectKey": "k", "source": "rtmpose", "challenge": {"counter": "juggles", "windowS": 30}}
    svc, seen = Service("skills", spec), {}
    assert batch.run(settings(tmp_path), make_io(svc, score_code=batch.SKILLS_NOT_CONFIGURED, seen=seen)) == 4
    assert "weights" not in seen
    assert seen["skills"] == spec
    assert svc.calls[-1]["errorCode"] == "engine_not_configured"
    svc2 = Service("skills", spec)
    assert batch.run(settings(tmp_path), make_io(svc2)) == 0
    assert [u[0] for u in svc2.uploads] == ["result.json"]


def test_an_unknown_kind_stops_before_any_video_is_read(tmp_path):
    svc, seen = Service("export", {}), {}
    assert batch.run(settings(tmp_path), make_io(svc, seen=seen)) == 4
    assert "weights" not in seen
    assert svc.calls[-1]["errorCode"] == "worker_failed"


def test_tracks_match_needs_the_same_ids_and_close_positions():
    assert batch.tracks_match({"tracks": EXPECT}, EXPECT)
    assert batch.tracks_match({"tracks": [{**EXPECT[0], "avgXM": 30.4}, EXPECT[1]]}, EXPECT)
    assert not batch.tracks_match({"tracks": [{**EXPECT[0], "avgXM": 30.6}, EXPECT[1]]}, EXPECT)
    assert not batch.tracks_match({"tracks": EXPECT}, [*EXPECT, {"trackId": "t9"}])
    assert not batch.tracks_match({"tracks": EXPECT}, [EXPECT[0], "t2"])
    assert batch.tracks_match({"tracks": []}, [])


def _obs(t_ms, box):
    return Observation(Frame(t_ms // 200, t_ms, 64, 36), Detection("player", 0.9, box))


def test_the_boxes_for_the_clip_step_blur_everyone_the_run_did_not_keep():
    kept = RawTrack(1, "player", None, [_obs(0, (1.0, 1.0, 5.0, 9.0)), _obs(200, (2.0, 1.0, 6.0, 9.0))])
    dropped = RawTrack(2, "player", None, [_obs(200, (30.0, 2.0, 34.0, 10.0))])
    tb = boxes_for_run(
        [("t1", kept, None, None)],
        [kept, dropped],
        [(400, (40.0, 3.0, 44.0, 11.0))],
        64,
        36,
        200,
    )
    wire = tb.to_wire()
    assert wire["width"] == 64 and wire["sampleMs"] == 200
    by_t = {m["tMs"]: m["boxes"] for m in wire["moments"]}
    assert by_t[0] == [{"trackId": "t1", "box": [1.0, 1.0, 5.0, 9.0]}]
    # The dropped track's box and the detection no track took are untracked (always blurred).
    assert {"trackId": None, "box": [30.0, 2.0, 34.0, 10.0]} in by_t[200]
    assert by_t[400] == [{"trackId": None, "box": [40.0, 3.0, 44.0, 11.0]}]
    # The wire reads back as the clip step's input.
    again = TrackBoxes.from_wire(json.loads(json.dumps(wire)))
    assert again.moments[200][0].track_id == "t1"


def test_the_analysis_leaves_its_boxes_with_the_result_ids_and_the_same_result():
    sink: dict = {}
    with_boxes = run_job(SPEC, boxes_sink=sink)
    # Asking for the boxes changes nothing in the result (the same run, read twice).
    assert with_boxes == run_job(SPEC)
    boxes = TrackBoxes.from_wire(sink["boxes"])
    seen = {b.track_id for bs in boxes.moments.values() for b in bs if b.track_id}
    assert seen == {t["trackId"] for t in with_boxes["tracks"]}
    assert boxes.width == SPEC["frame"]["width"] and boxes.sample_ms == round(1000 / SPEC["analysisFps"])


def test_the_cli_writes_the_boxes_only_when_asked(tmp_path):
    job = tmp_path / "job.json"
    job.write_text(json.dumps(SPEC), encoding="utf-8")
    out, boxes = tmp_path / "out.json", tmp_path / "boxes.json"
    assert cli(["--job", str(job), "--out", str(out)]) == 0
    assert not boxes.exists()
    assert cli(["--job", str(job), "--out", str(out), "--boxes-out", str(boxes)]) == 0
    assert json.loads(boxes.read_text(encoding="utf-8"))["moments"]
