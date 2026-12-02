"""Compare v1 and v2 on one or more labelled sets; JSON and a short Markdown table out.

    python -m worker.evaluation.compare \\
        --set supplier=eval/supplier-test.json --set oryx-clip-1=eval/oryx-clip-1.json \\
        --pred v1:supplier=eval/v1-supplier.json --pred v2:supplier=eval/v2-supplier.json \\
        --pred v1:oryx-clip-1=eval/v1-oryx-1.json --pred v2:oryx-clip-1=eval/v2-oryx-1.json \\
        --thresholds v1=thresholds-v1.json --out report.json --markdown report.md

A supplier COCO export is turned into a set with ``--coco supplier=_annotations.coco.json``
(``--remap "<category>=player"`` to test the dropped-class hypothesis).

The verdict is advisory and conservative: the default model stays unless the challenger is clearly
better on consented clips. Nothing here changes a default; the switch is a weights record
(``detectors/weights.py``), made by a person.

Which model is the default: the CLI keeps ``DEFAULT_MODEL`` ("v1", the CTO decision of 26 Nov) for
the owner's local comparison of the football fine-tunes, which ADR 0073 (CTO ruling of 27 Nov)
no longer ships. The in-region evaluation (``doha_job``) passes ``default`` = the generic
``rfdetr-small-coco`` weights and compares a later v3 against it on the same clips
(cbc6fc6270:docs/plans/video-eval-doha-2026-11-27.md).
"""

from __future__ import annotations

import argparse
import json
from typing import Mapping, Optional, Sequence

from .scoring import ModelReport, score
from .sets import EvalSet, Predictions, eval_set_to_dict, from_coco, load_eval_set, load_predictions

DEFAULT_MODEL = "v1"
# The product's bar before coaches see numbers (cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md) and
# the v3 trigger of cbc6fc6270:docs/plans/video-model-finding-2026-11-17.md section 6.
BAR = {"person_precision": 0.95, "person_recall": 0.95, "ball_recall": 0.80}
V3_TRIGGER = {"person": 0.90, "ball_recall": 0.50}


def _pooled(reports: Sequence[ModelReport], row: str) -> tuple[Optional[float], Optional[float]]:
    tp = sum(r.operating[row].tp for r in reports)
    fp = sum(r.operating[row].fp for r in reports)
    fn = sum(r.operating[row].fn for r in reports)
    p = tp / (tp + fp) if tp + fp else None
    rc = tp / (tp + fn) if tp + fn else None
    return p, rc


def verdict(
    reports: Mapping[str, Sequence[ModelReport]], challenger: str = "v2", default: str = DEFAULT_MODEL
) -> dict:
    """Advisory call between the default (``default``) and the challenger, on consented clips only.

    Switch only when, pooled over the consented clips at each model's operating thresholds, the
    challenger's person recall is at least 3 points higher, its person precision at most 2 points
    lower, its ball recall at most 5 points lower, and it has no more ID switches or phantom tracks.
    Without consented clips the answer is "keep" with the reason "not measured on academy footage":
    the supplier test set alone never moves the default.
    """
    base = [r for r in reports.get(default, []) if r.kind == "consented_clip"]
    chal = [r for r in reports.get(challenger, []) if r.kind == "consented_clip"]
    out: dict = {"default": default, "challenger": challenger, "advisory": True}
    if not base or not chal:
        out.update(call="keep", reason="not measured on consented academy footage")
        return out
    bp, br = _pooled(base, "person")
    cp, cr = _pooled(chal, "person")
    _, bb = _pooled(base, "ball")
    _, cb = _pooled(chal, "ball")

    def track_sum(rs: Sequence[ModelReport], attr: str) -> int:
        return sum(getattr(r.tracking, attr) for r in rs if r.tracking)

    checks = {
        "personRecallUp3": cr is not None and br is not None and cr - br >= 0.03,
        "personPrecisionDownAtMost2": cp is not None and bp is not None and bp - cp <= 0.02,
        "ballRecallDownAtMost5": (cb or 0.0) >= (bb or 0.0) - 0.05,
        "noMoreIdSwitches": track_sum(chal, "id_switches") <= track_sum(base, "id_switches"),
        "noMorePhantomTracks": track_sum(chal, "phantom_tracks") <= track_sum(base, "phantom_tracks"),
    }
    out["checks"] = checks
    out["call"] = "switch" if all(checks.values()) else "keep"
    out["reason"] = "challenger clearly better on consented clips" if out["call"] == "switch" else "default kept"
    best = chal if out["call"] == "switch" else base
    p, r = _pooled(best, "person")
    _, b = _pooled(best, "ball")
    out["meetsProductBar"] = bool(
        p is not None and r is not None and p >= BAR["person_precision"] and r >= BAR["person_recall"]
        and (b or 0.0) >= BAR["ball_recall"]
    )
    out["considerV3"] = bool(
        p is None or r is None or p < V3_TRIGGER["person"] or r < V3_TRIGGER["person"]
        or (b or 0.0) < V3_TRIGGER["ball_recall"]
    )
    return out


def compare(
    sets: Mapping[str, EvalSet],
    preds: Mapping[tuple[str, str], Predictions],
    thresholds: Optional[Mapping[str, Mapping[str, float]]] = None,
    default: str = DEFAULT_MODEL,
) -> dict:
    """Score every predictions file against its set; the verdicts weigh each challenger against the default."""
    reports: dict[str, list[ModelReport]] = {}
    for (model, set_name), p in sorted(preds.items()):
        gt = sets.get(set_name)
        if gt is None:
            raise SystemExit(f"no set named {set_name!r}")
        reports.setdefault(model, []).append(score(gt, p, (thresholds or {}).get(model)))
    challengers = [m for m in reports if m != default]
    return {
        "sets": {
            name: {"kind": s.kind, "frames": len(s.frames), "unmappedBoxes": s.unmapped} for name, s in sets.items()
        },
        "models": {m: [r.as_dict() for r in rs] for m, rs in reports.items()},
        "verdicts": [verdict(reports, c, default) for c in challengers],
    }


def _pct(v: Optional[float]) -> str:
    return "n/a" if v is None else f"{v * 100:.1f}"


def markdown(report: dict) -> str:
    """The comparison report as a Markdown table."""
    lines = ["# Detector comparison", "", "Precision / recall in %, IoU 0.5, at each model's operating thresholds.", ""]
    lines.append("| Set | Model | Ball | Goalkeeper | Player | Referee | Person | ID switches | Tracks/person | Phantoms | Shirt acc. |")
    lines.append("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    for model, rows in report["models"].items():
        for r in rows:
            cells = [f"{_pct(r['operating'][c]['precision'])} / {_pct(r['operating'][c]['recall'])}"
                     for c in ("ball", "goalkeeper", "player", "referee", "person")]
            t = r["tracking"] or {}
            sn = (t.get("shirtNumbers") or {}).get("accuracy")
            lines.append(
                f"| {r['setId']} | {model} | " + " | ".join(cells)
                + f" | {t.get('idSwitches', 'n/a')} | {t.get('tracksPerPerson', 'n/a')} | {t.get('phantomTracks', 'n/a')} | {_pct(sn)} |"
            )
    lines.append("")
    for name, s in report["sets"].items():
        if s["unmappedBoxes"]:
            parts = ", ".join(f"{k}: {v}" for k, v in s["unmappedBoxes"].items())
            lines.append(f"- Set {name}: boxes not scored (not one of the four classes): {parts}.")
    for v in report["verdicts"]:
        lines.append(
            f"- Verdict (advisory) {v['default']} vs {v['challenger']}: **{v['call']}** ({v['reason']})."
            + (" Neither meets the product bar; consider a v3." if v.get("considerV3") else "")
        )
    return "\n".join(lines) + "\n"


def _pairs(values: Sequence[str], what: str) -> list[tuple[str, str]]:
    out = []
    for v in values:
        if "=" not in v:
            raise SystemExit(f"--{what} wants name=path, got {v!r}")
        k, p = v.split("=", 1)
        out.append((k, p))
    return out


def cli(argv: Optional[Sequence[str]] = None) -> int:
    """Compare detector weights on labelled sets and write the JSON (and Markdown) report."""
    ap = argparse.ArgumentParser(description="Compare detector weights on labelled sets (ACA-850).")
    ap.add_argument("--set", action="append", default=[], help="name=path to an eval set JSON")
    ap.add_argument("--coco", action="append", default=[], help="name=path to a supplier COCO export")
    ap.add_argument("--remap", action="append", default=[], help="'<category>=<class>' for COCO imports")
    ap.add_argument("--pred", action="append", default=[], help="model:set=path to a predictions JSON")
    ap.add_argument("--thresholds", action="append", default=[], help="model=path to a JSON of per-class thresholds")
    ap.add_argument("--write-set", default=None, help="write the (first) COCO import as an eval set JSON")
    ap.add_argument("--out", default=None)
    ap.add_argument("--markdown", default=None)
    a = ap.parse_args(argv)

    remap = dict(_pairs(a.remap, "remap"))
    sets: dict[str, EvalSet] = {name: load_eval_set(p) for name, p in _pairs(a.set, "set")}
    for name, p in _pairs(a.coco, "coco"):
        with open(p, encoding="utf-8") as fh:
            sets[name] = from_coco(json.load(fh), set_id=name, remap=remap)
        if a.write_set:
            with open(a.write_set, "w", encoding="utf-8") as fh:
                json.dump(eval_set_to_dict(sets[name]), fh)
    preds: dict[tuple[str, str], Predictions] = {}
    for key, p in _pairs(a.pred, "pred"):
        if ":" not in key:
            raise SystemExit(f"--pred wants model:set=path, got {key!r}")
        model, set_name = key.split(":", 1)
        preds[(model, set_name)] = load_predictions(p)
    thresholds = {}
    for model, p in _pairs(a.thresholds, "thresholds"):
        with open(p, encoding="utf-8") as fh:
            thresholds[model] = {k: float(v) for k, v in json.load(fh).items()}
    report = compare(sets, preds, thresholds)
    text = json.dumps(report, indent=1)
    if a.out:
        with open(a.out, "w", encoding="utf-8") as fh:
            fh.write(text)
    if a.markdown:
        with open(a.markdown, "w", encoding="utf-8") as fh:
            fh.write(markdown(report))
    if not a.out and not a.markdown:
        print(markdown(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())
