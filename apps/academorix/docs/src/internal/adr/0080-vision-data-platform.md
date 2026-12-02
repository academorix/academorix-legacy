# 0080 — The Vision data platform: a Parquet tracking store read by DuckDB, aggregate and edges tables and pgvector text search in the video-analysis Postgres; no Kafka, Milvus or Neo4j

- Status: Accepted (1 Dec 2026, by the CTO in the Wave 0 close pass of ACA-2834, as built on development:
  7903fd7bc3, 8fa246f7d8, 66acf7a2e6, fixtures 9d41be206e). Amended the same day for the AWS target
  ([ADR 0088](0088-move-from-gcp-to-aws-ks-me-central-1.md)): see "Amendment (1 Dec 2026): the AWS target" below.
  Drafted for ACA-2834, Vision plan phase P3.
- Date: 2026-11-29 (accepted 2026-12-01)
- Deciders: Idris (CTO), the owner; drafted by Claude
- Builds on: [ADR 0041](0041-video-analysis-pipeline.md) (the pipeline), [ADR 0042](0042-object-detector-licence.md)
  (the detector licence), [ADR 0073](0073-video-analysis-cpu-doha.md) (Doha CPU job, EU GPU job, the
  signed worker protocol), the Linear document "Vision: the full plan" (29 Nov 2026) sections 2 to 9,
  `apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`
- Linear: ACA-2834 (this platform), ACA-2829 (the match data it stores), ACA-2830 to ACA-2833 (cameras)

## Context

- The pipeline (ADR 0041, 0073) already turns a match video into tracks, events and per-player numbers in
  the video-analysis Postgres. ACA-2829 added pass receivers, sides, periods, pressing, set pieces and the
  numbers per period. What is missing is the data platform the Vision plan (section 5) asks for: the full
  tracking data kept so a **new metric can be worked out for a past match without the GPU**, numbers ready
  for **charts and the Assistant in milliseconds**, **search** over what happened, and **graphs** (pass
  networks, who played with whom).
- The proposed diagram reviewed in the plan (section 2) used Kafka for the frames, Milvus for embeddings
  and Neo4j for graphs. The plan changes all three. This ADR records the storage decisions and why.
- **Scale we design for** (planning figures, to be measured in the pilot): an academy has 5 to 20 teams,
  each with 20 to 40 analysed matches a season, so at most about 800 matches per academy and season. A
  60-minute match tracked at 10 to 25 Hz is 0.5 to 3 million position rows (about 20 to 60 MB of Parquet,
  ZSTD); its derived numbers are a few thousand rows; its pass network has at most a squad's tracks (fewer
  than 25 nodes) and a few hundred edges; its search entries are at most a few thousand short texts. Live
  cameras in the first year: tens per region, not hundreds.
- **Children's data.** Every number about a child is behind the guardian's video consent. The rules of the
  DPIA and the plan's section 8 stand unchanged: no face recognition and no stored frames, crops or image
  embeddings; identity is a shirt number plus a coach's confirmation; players without video consent are
  recorded but never measured or named; opponents are anonymous; a coach reviews before a family sees
  anything; raw video is kept 30 days; all of it is stored in the production region.

## Threat model

| Asset | Who must not get it | Threat | Control (decision) |
| --- | --- | --- | --- |
| Positions of every person on the pitch, per frame (the tracking file) | anyone but the Doha CPU job; other academies; families | a link or download of the file; a file kept after consent ends; a copy left behind by a rewrite | a sealed file slot (no download, no owned URL), the worker's 15-minute link only (1); strict removal and fail-closed deletion (3, 10) |
| Numbers of a child who has no consent | everyone | the file read for a non-consented track; aggregates or edges built from it | the recompute reports only the tracks the service names (2); approval rewrites the file down to the consented players (3); aggregates read only linked, consented athletes (4) |
| One academy's rows | another academy | a query without the tenant | every new table tenant-owned with RLS ENABLE + FORCE (4 to 6); isolation tests |
| Search text (coach notes may name a child) | families, other academies, models | an image or face embedding; text leaving the region | text only, embedded in-process, no model, no transfer (6); RLS; erased by athlete (10) |
| The worker's spec and result | an attacker on the network; a compromised worker | a result that adds an athlete id, a URL or an embedding; a rewrite that keeps a dropped track | the signed protocol of ADR 0073; strict result schemas on both sides; the loader checks the rewrite left out every dropped track (2, 3) |
| A withdrawal | the child | the file, aggregates, edges or search entries outliving the consent | one erasure path across every store, the file rewritten or deleted (10) |

Out of scope here (runbook items): the bucket's own encryption and access logs (platform files), the Cloud
Run job's identity (ADR 0073), an operator with database access.

## Decision

1. **The tracking store is one Parquet file per match.** One row per track per analysed frame: `track_id`
   (the result's `t1`, `t2` … or `ball`), `frame`, `t_ms`, `x_m`, `y_m`, `team_side`, `role`, and one
   key-value entry with the schema version, the analysis rate, the frame count, the video's length and the
   pitch size. Nothing else ever: the worker refuses a file with any other column
   (`workers/vision/video-analysis/src/worker/tracking/store.py`). Rows sorted by track and frame, ZSTD, row groups of
   131,072 rows. The match's analysis job writes it beside its result (`tracking.parquet`) when the
   academy's `video.analysis.dataPlatform` flag is on and the job runs remotely (the Doha CPU job, or the
   EU GPU job, which writes it in its RAM scratch and uploads it like the result). The service copies it
   into the match's **`video_tracking` file slot** (platform files: the private bucket in the region,
   strict removal, sealed: never signed by the generic download or an owned URL; the only reader is the
   Doha CPU job, through a 15-minute link). The fake runner reads no video and writes no file; neither does
   the developer-machine runner.
2. **Recompute without the GPU: DuckDB on the Doha CPU job.** A new kind of job, `tracking`, runs only on
   the Doha CPU job (`"cloudrun"`, me-central1), never on a GPU and never outside Doha; it reads the
   tracking file and no video. `op: recompute` rebuilds each track's path with DuckDB (only the columns
   and tracks asked for, the drop list left out, rows in order) and runs the very functions the analysis
   ran (`stages.matchdata.period_metrics`), so a recompute over an unchanged file gives exactly the
   analysis's numbers (`tests/test_tracking_recompute.py`: every per-period number with match data on,
   every whole-match number with it off). DuckDB SQL computes the per-5-minute windows and who was on the
   pitch with whom; the worker computes the pass network's numbers. The service names the tracks the job
   may report (`keepTracks`: our side's tracks still kept) and the tracks it must not read
   (`dropTracks`); the reviewed events (a coach's corrections included) come from Postgres in the spec;
   sprints are found again from the positions. A recompute runs after a match's file is stored, after the
   file is rewritten (approval, withdrawal) and when a coach asks (`POST /video/matches/:id/recompute`),
   which is how a new metric reaches past matches. For a match the fake runner analysed, the service loads
   the shared fake results the worker's own recompute made from the fake match
   (`fixtures/tracking-result-v1-*.json`, pytest checks they match the code), so the boards work in
   development and staging; those keep the pipeline's numbers and add windows, edges and network numbers
   only.
3. **Retention follows the raw video, and approval minimises the file.** The file lives at most as long as
   the match's raw video (30 days after upload): it is deleted with the raw video by the retention cron,
   with the match, and with the academy. We do not argue for longer: a season-long copy for late
   recomputes would hold children's positions for months and needs its own DPIA entry, so it is a later
   owner decision. **Before review** the file holds every track (the coach has not said yet who is who; the
   raw video, kept as long, shows the same people). **At approval** the file is rewritten to keep only the
   ball and our tracks linked to a consented athlete (the DPIA's finding #27: a non-consented child's
   track lives only for the length of the job; opponents and referees are not academy members). A rewrite
   is a `tracking` job with `op: rewrite`: DuckDB writes the file anew without the dropped tracks; the
   service checks the result names every dropped track and that the new file holds none of them, removes
   the old file (strict removal) and stores the new one. While a rewrite is pending the file is read by
   nobody (a recompute is refused). **Fail closed:** when a rewrite cannot run (no Doha job in the
   environment, a switch off, the job failing three times) or has not finished within 24 hours, the whole
   file is deleted; the match keeps its stored numbers and loses only the recompute.
4. **Aggregate tables in the video-analysis Postgres, refreshed per approved match.** Per player and match
   (each period and the whole match), per player and 5-minute window, per team and match (each period),
   and per season (player and team: matches, total, best, average). Player rows come only from tracks
   linked to a consented athlete on an approved match; team rows sum the players measured (an excluded
   child adds nothing); a match analysed by the demo engine is marked `sample` and kept apart in the
   season rows. They are refreshed at approval, after a recompute of an approved match, after a consent
   withdrawal and when a match is deleted, with set-based SQL in the caller's tenant transaction. The
   season is July to June (`videoSeasonKey`). Indexed by (tenant, team, season) and (tenant, athlete,
   season), so each board's query reads a few hundred rows; the target is under 100 ms per board query.
   They are the pipeline's analytics, never development readings, and never leave the service except
   through the coach's endpoints.
5. **Edges tables for graphs.** `video_pass_edges` (match, from track, to track, period, count) and
   `video_together_edges` (match, two tracks, period, seconds on the pitch together), our side's tracks
   only; the network numbers per track (passes made and received, partners, betweenness) and per team
   (tracks, passes, density, reciprocity) are computed in the worker and stored in
   `video_network_metrics`. A pass network of 25 nodes is a list of edges, not a graph database.
6. **Search: pgvector (HNSW) over text only.** `video_search_entries` holds one short English text per
   event (its kind, outcome, direction, set piece, side and period: no name), per tagged moment (the tag
   and the coach's note), per playlist (its title and note) and per playlist item (its note), with the
   match, the time window, our track and the linked athlete. Embeddings are made in-process by
   `hash-256-v1`: a deterministic text embedding (words and character trigrams hashed into 256
   dimensions, L2-normalised; any language). **No model and no transfer:** nothing leaves the service, so no
   AI consent, region or cost question arises; a semantic model through the AI gate can replace it later
   by re-embedding (the `embedder` column), as an owner decision. The embedder accepts text and nothing
   else (a data URI, a base64 blob or a binary string is refused), and there is no image, frame, crop or
   face embedding anywhere, ever (DPIA). Search answers cited clips: the match, the fixture, the time
   window and the source, for the coach of the team only; RLS applies. Entries are rebuilt when a source
   changes and erased with the athlete.
7. **PostGIS only where a board needs it.** No board of phase P4 has a zone query yet; the pitch positions
   in the edges and events tables are metres and simple ranges answer "in the box". When a board needs a
   real zone query, PostGIS is enabled in this database for it, not a separate store.
8. **No Kafka, no Milvus, no Neo4j, at our scale.**
   - **Kafka:** we process stored segments after the match, not frames on a bus; the job table plus
     Encore Pub/Sub carries a few jobs per match. Kafka earns its operations only with hundreds of cameras
     streaming at once. Live work later runs on the venue box (ACA-2833).
   - **Milvus:** at most millions of short text vectors per region; pgvector's HNSW answers that in
     milliseconds in the database we already run, with RLS and the same backups, retention and erasure.
     A second vector store would copy children's data to a system with none of those.
   - **Neo4j:** each graph is one match's few hundred edges; SQL and a few lines of Python compute the
     numbers. A graph database would be a second copy to erase.
   - The guard `packages/academorix/cli/src/core/scripts/check/check-ai-deps.script.mjs` refuses Kafka clients, graph database drivers and now
     Milvus clients in every manifest.
9. **Behind a flag, off in production.** `video.analysis.dataPlatform` (tenant, on in staging only, off in
   production and in no day-1 list). Off: the job spec has no `trackingStore`, no file is copied, no
   tracking job starts, nothing is indexed or aggregated, and the five endpoints answer `not_found`. A
   `tracking` job also answers the kill switches (`video.analysis`, `video.analysis.dataPlatform`, the
   global privacy switch): off, the job stops and a pending rewrite falls back to deleting the file.
10. **One erasure path for a consent withdrawal.** In the same transaction that unlinks the athlete's
    tracks (`unlinkAthlete` → `forgetTracks`): their windows, edges, network numbers and search entries are
    deleted, and each affected match's tracking file is marked for a rewrite without those tracks. Then:
    the athlete's aggregate rows go, the team and season rows of the affected matches are rebuilt, the
    search entries are rebuilt without the athlete, and the rewrites start (or the files are deleted,
    decision 3). An approval's exclusions take the same path.

## Amendment (1 Dec 2026): the AWS target

[ADR 0088](0088-move-from-gcp-to-aws-ks-me-central-1.md) makes AWS in the UAE (KS account, me-central-1) the
target and keeps Google Cloud in Doha ready, with one residency profile per environment choosing between them.
The decisions above stand; only the place they run follows the profile:

- **"The Doha CPU job"** in decisions 1 to 3 and 9 means the environment's CPU job runner: the Cloud Run job in
  Doha (me-central1) on the GCP profile, the ECS task on Fargate in me-central-1 on the AWS profile (ADR 0088,
  precondition P4). The `tracking` job still runs only on that CPU runner, in the storage region, never on a GPU.
- **The `video_tracking` file slot** lives in the private video store of the environment's region: GCS in Doha
  on the GCP profile, S3 in me-central-1 on the AWS profile (ADR 0088, P4). Retention, sealing, strict removal
  and the 15-minute worker link are unchanged.
- **The EU GPU job** of decision 1 follows ADR 0088 section 6: Modal for agents and development (synthetic or
  openly licensed adult video only), AWS in the KS account for production once the GPU quota is granted; until
  then the production runner stays `fake`, so no tracking file is written in production.
- **Production stays off.** `video.analysis.dataPlatform` remains off in production (decision 9) whichever
  cloud serves it.

### Before migration 14 deploys to production (environment gates, not decisions)

1. **pgvector on the production database.** `14_data_platform.up.sql` runs `CREATE EXTENSION IF NOT EXISTS
   vector`. pgvector was confirmed on staging (GCP, 0.8.7, 30 Nov). It must be confirmed on the AWS production
   database (the RDS instance of ADR 0088) before the migration deploys there. A missing extension fails the
   migration, so the deploy stops safely and no data is touched.
2. **Vision images for the AWS target.** The vision CPU image (the `tracking` and analysis job) and the GPU
   image are rebuilt for the AWS runners (ECS on Fargate, and the production GPU of ADR 0088 section 6) before
   the AWS profile runs any remote vision job. Until then the runner stays `fake` and the data platform reads
   only the shared sample results (decision 2).

## Consequences

- A new metric can be computed for any match whose file is still kept (30 days) without the GPU; after
  that, the stored numbers remain and a new metric needs a new analysis while the raw video exists, or
  nothing. This is deliberate (decision 3).
- After approval the recompute sees only consented players: team shape numbers that need every player
  (compactness, width) are not recomputed from the minimised file; they stay as the analysis made them.
- Charts and the Assistant read aggregates in milliseconds; aggregates lag a withdrawal only for the length
  of the subscription's transaction.
- `hash-256-v1` finds moments that share words and spellings, not synonyms; replacing it is a re-embed.
- One more kind of Doha CPU job (seconds of CPU per match), and one more file per match in the region's
  private bucket (20 to 60 MB for 30 days), counted against the academy's storage like the raw video.

## Alternatives considered

- **Keep only Postgres rows, no file.** Every frame of every track in Postgres is 0.5 to 3 million rows per
  match: heavy for the service database and its backups, and slower to scan than a columnar file.
- **Keep the file for the season.** Rejected for now (decision 3).
- **A semantic embedding model now.** Needs the AI gate, consent and a region decision for children's
  coach notes; the hash embedding gives search on day one with none of that.
- **Kafka, Milvus, Neo4j.** Rejected (decision 8).
