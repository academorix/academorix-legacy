"""Which footage the detector evaluation may read (ADR 0073 decision 5, ACA-850).

Measuring a detector on video is a consent question before it is an engineering one. One word names
where a clip comes from; it is the same word as the label file's ``kind`` (``sets.SET_KINDS``):

- ``synthetic``: rendered or generated video with no real person in it. Allowed.
- ``licensed_adult``: openly licensed footage of adult football (the ADR 0042 clip and its kind),
  with its licence kept next to the file. Allowed.
- ``supplier_test``: the supplier's COCO export of the football dataset (DFL Bundesliga frames,
  competition use only as far as we know, ADR 0073 "Context"). The owner's local comparison only;
  never read by the in-region job.
- ``consented_clip``: footage an academy recorded, which means children. **Refused, always, in this
  phase**, wherever it is asked for.

Why academy footage is refused even with a guardian's yes: evaluating a detector on academy clips is
its own purpose. It needs its own consent kind and wording (the B9 draft in
``apps/academorix/docs/src/internal/policies/ai-consent-texts.md`` is the starting text; not B12, which covers analysis for the
child's own coaches and family, and not ``video_analysis``), its own row in
``apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`` and the owner's signature. None of the three exists, so no
code path here reads an academy clip. There is no flag, environment variable or argument that opens
this refusal: it is replaced in code, in a reviewed change that names the consent purpose and the
DPIA row, once both exist (cbc6fc6270:docs/plans/video-eval-doha-2026-11-27.md section 7).
"""

from __future__ import annotations

ACADEMY = "consented_clip"
SOURCES = ("synthetic", "licensed_adult", "supplier_test", ACADEMY)
# What the in-region evaluation job may read (cbc6fc6270:docs/plans/video-eval-doha-2026-11-27.md).
IN_REGION_SOURCES = ("synthetic", "licensed_adult")

# The consent purpose and the DPIA row that evaluation on academy footage would need. Neither exists;
# they stay None until the owner signs both, and even then the refusal below changes only in code.
ACADEMY_EVAL_CONSENT_PURPOSE: None = None
ACADEMY_EVAL_DPIA_ROW: None = None

ACADEMY_REFUSAL = (
    "academy footage is not evaluated: it needs its own consent purpose and its own DPIA row, "
    "signed by the owner (ADR 0073 decision 5); neither exists"
)


class FootageRefused(PermissionError):
    """The evaluation was asked to read footage it must not read."""


class AcademyFootageRefused(FootageRefused):
    """Academy (children's) footage: refused in every case in this phase."""


def check_source(source: object, *, in_region: bool = False) -> str:
    """The source word, or a refusal. Academy footage is refused first and in every case."""
    s = source if isinstance(source, str) else ""
    if s.strip().lower() in {ACADEMY, "academy_clip", "academy"}:
        raise AcademyFootageRefused(ACADEMY_REFUSAL)
    if s not in SOURCES:
        raise FootageRefused(f"unknown footage source {s[:40]!r}")
    if in_region and s not in IN_REGION_SOURCES:
        raise FootageRefused(f"the in-region evaluation does not read {s!r} footage")
    return s
