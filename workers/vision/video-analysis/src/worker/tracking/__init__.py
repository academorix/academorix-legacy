"""The tracking store (ADR 0080): every track's position per analysed frame, one Parquet file per match.

``store`` writes and rewrites the file (the match job writes it beside its result; a consent
withdrawal or the approval rewrites it without the tracks no one may keep). ``recompute`` reads it
with DuckDB, on the Doha CPU job, so a new number can be worked out for a past match without running
the detector again. Positions, frame indexes and the track's side and role only: never an athlete
id, a name, a frame, a crop or an embedding.
"""
