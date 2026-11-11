# 0034 — Community video: a provider interface with a fake provider; no real provider yet

- Status: Proposed
- Date: 2026-11-11
- Deciders: owner (chooses the provider); drafted by Claude
- Spec: [`docs/specs/055-academy-community`](../specs/055-academy-community/design.md) §9 · CD-2, CD-3

## Context

Video clips on posts, live match streams and their replays need direct device upload,
transcoding, adaptive playback and per-viewer playback authorisation. The files service is sized
for documents and photos (10 MB through our own API, no transcoding). The owner asked on
2026-11-11 that no real video provider is picked or called yet.

## Decision

1. **One interface, `VideoProvider`** (`services/comms/community/video/provider.ts`): create a
   direct upload, read an asset's status, mint a per-member playback token (≤ 1 hour), delete an
   asset, create a live stream, end it (returning the replay asset, if any).
2. **Only a fake provider exists** (`video/fake.ts`): deterministic references, a recording log
   for tests (ADR 0017), and it refuses to run outside test and development.
3. **Clips and replays are stored at the video provider**, never in our bucket; the database
   keeps provider references only. A stream key never reaches a client, a log or the audit trail.
4. **With no provider configured, video is off**: `communityHome.video` is false, `requestClipUpload`
   and the live writes answer `failed_precondition`, and the clients hide the entry points.
   Photos, stories with photos, comments and reactions do not depend on a provider.
5. **Photos stay on the files service** (private bucket, virus scan, signed URLs, EXIF-free
   derived variant).

## Shortlist (owner decision)

| Provider | For | Against | Needs |
| --- | --- | --- | --- |
| AWS IVS (+ S3) | same cloud as storage; 3–5 s latency; signed playback tokens | more parts to wire (IVS, S3, optional MediaConvert for clips) | IVS enabled in the account and region, a playback key pair, a budget |
| Mux | one API for upload, live, replay, signed playback; good players | a new processor of children's video outside AWS | an account, a signing key, a DPA, a region choice |
| Cloudflare Stream | lowest cost; signed URLs | today's rule keeps Cloudflare to DNS / static / WAF | the owner lifting that rule, a subscription, a signing key |

## Consequences

- The live and clip code paths are tested end to end against the fake.
- Choosing a provider is an adapter file, its secrets (`secret("…")`, values set by a human) and
  a DPIA update — no schema change.

## Revival trigger

The owner picks a provider: write its adapter, accept this ADR with the choice, update the DPIA.
