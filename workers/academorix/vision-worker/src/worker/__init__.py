"""Academorix video analysis worker (phase 5a, ADR 0041).

A batch worker, not a web service: one job spec in, a ``VideoResultV1`` JSON out. The Encore
backend (``services/academorix/coaching/video-analysis``) owns the API, permissions, tenancy, consent and
credits; this worker never sees an athlete id, a name or a face.
"""

__all__ = ["__version__"]

__version__ = "0.1.0"
