# Request to Cloudflare: where Stream keeps and serves video (ACA-948, COM-3)

Status: **Draft for counsel review.** Not legal advice. The owner may send part A as it stands.

| | |
|---|---|
| Who reviews it | Cloudflare (the account team, or Cloudflare's privacy / data protection team). Before sending, the owner reads it; the DPO may check it |
| Who sends it | The owner, from the Academorix Cloudflare account (support case or account team), so the reply is tied to the account |
| What we need back | A **written** answer to each question in part A, on Cloudflare letterhead or from a Cloudflare address, naming who answers and their role. A plain "yes" or "no" to question 1 is the key answer |
| By when | TO SET |
| Where the reply goes | Filed on Linear ACA-948 (PDF or the email exported as PDF). Then the owner decides on residency (part C) |

## What we do until the reply is filed

- Community video (clips, live streams, replays) **stays off** for every academy whose data must stay in the UAE.
  This is the CTO decision of 26 Nov 2026 on ACA-948. It needs no build: video is already off.
- Two switches keep it off, and both must be on for video to work
  (`services/comms/community/video/registry.ts`):
  - the secret `CloudflareStream` (set by a human; the value `off` means off), and
  - the platform flag `community.video.available` (off in development, staging and production; not tenant-overridable;
    `packages/academorix/api/src/flags.ts`).
- Posts, photos, comments and every other community record stay in our own backend either way.

---

## Part A: the letter to send

> **Subject:** Cloudflare Stream: data location for a UAE customer (written confirmation requested)
>
> Hello,
>
> We are Figentra Technologies FZ-LLC, a company in the United Arab Emirates. Our product is Academorix, software for
> sports academies. We plan to use Cloudflare Stream for short video clips, live match streams and their replays,
> inside private academy communities. Many of the people in these videos are children.
>
> Our customers expect personal data to stay in the UAE. UAE data protection law also limits transfers of personal
> data abroad. So before we turn Stream on for a UAE academy, we need Cloudflare's written answer to the questions
> below. Please answer each one by number.
>
> **How we use Stream today (all from our code, not yet live with real data):**
>
> - Clips: direct creator uploads (`POST /accounts/{account}/stream/direct_upload`), at most 200 MB and 60 seconds,
>   created with `requireSignedURLs: true`.
> - Live: one live input per session (`POST /accounts/{account}/stream/live_inputs`), RTMPS ingest only,
>   `recording.mode = automatic`, `requireSignedURLs: true`. We never use WebRTC (WHIP / WHEP).
> - Playback: signed tokens only (RS256, our account signing key, at most one hour; we issue 15 minutes). HLS from
>   `customer-<code>.cloudflarestream.com`.
> - Metadata we send: an academy id and a kind word (`community_clip`, `community_live`). Never a name or a caption.
> - Deletion: we delete clips, recordings and live inputs through the API when an academy's replay window ends
>   (0 to 30 days), on consent withdrawal, and on erasure.
>
> **Questions**
>
> 1. **Region pinning.** Can a Stream customer keep **stored** video (uploads, live recordings, every rendition and
>    every copy, backups included) only in the UAE? If not the UAE, in a named Gulf country (for example Saudi Arabia
>    or Qatar)? If yes: which product or plan gives this (for example the Data Localization Suite or Regional
>    Services), and does it cover Stream today? Please answer yes or no first.
> 2. **Delivery.** When a viewer plays a video, can delivery (edge cache and segments) be limited to data centres in
>    the UAE or a named Gulf region? If not, which locations may hold cached copies, and for how long?
> 3. **Transcoding and thumbnails.** Where does Stream encode uploads into renditions and make thumbnails? Can that
>    processing be kept in the same region as storage?
> 4. **Live ingest.** Where is an RTMPS live stream received and processed (ingest point, live transcoding,
>    recording)? Can that be kept in the region?
> 5. **Signed URL checks.** Where are signed playback tokens checked? Does that check log the token, the IP address
>    or the user agent, where, and for how long?
> 6. **Logs and metadata.** Where are Stream logs, analytics and video metadata (ids, durations, our `meta` fields)
>    stored? Does the Customer Metadata Boundary (or an equivalent) cover Stream?
> 7. **Sub-processors.** Which sub-processors (if any) handle Stream video or Stream metadata, and in which
>    countries? Please point us to the list that covers Stream.
> 8. **Data processing terms.** Does Cloudflare's Data Processing Addendum cover Stream as a service in which
>    Cloudflare is our processor? Which transfer mechanism applies for data leaving the UAE?
> 9. **Deletion.** After we delete a video or a live input through the API, how long until every copy is gone
>    (storage, renditions, caches, backups)? Is anything kept after that, and why?
> 10. **Staff access.** Can Cloudflare staff outside the region access stored video? Under what controls?
> 11. **Children's data.** Does Cloudflare place any limit on processing video of children through Stream?
> 12. **Changes.** Will Cloudflare tell us in advance if the answers above change?
>
> If a region option needs a contract or a plan change, please tell us what it is and its price, so we can decide.
>
> Thank you. Please reply to this case, or to `hello@academorix.com`.
>
> [Sender name and role — TO CONFIRM]
> Figentra Technologies FZ-LLC (Academorix)

---

## Part B: for us only (do not send) — the facts behind the letter

| Fact | Where it comes from |
|---|---|
| Stream is the chosen provider, behind one interface, with a fake for tests | ADR 0034 (`apps/academorix/docs/src/internal/adr/0034-video-provider-interface.md`) |
| No call has been made to a real Cloudflare account from this code yet | ADR 0034, Consequences |
| Uploads: direct creator upload, `maxDurationSeconds`, `requireSignedURLs: true`, upload link valid 15 minutes, `meta: { tenant, kind }` | `services/comms/community/video/cloudflare.ts` `createUpload` |
| Live: live input with `recording: { mode: "automatic", requireSignedURLs: true, timeoutSeconds: 30 }`; RTMPS only; WHIP URL never read | `cloudflare.ts` `createStream`; ADR 0034 decision 7 |
| Playback token: RS256, signed locally, 60 s to 1 hour; the product asks for 15 minutes; no per-viewer binding | `cloudflare.ts` `token`, `playback`; ADR 0034 decision 1 |
| Replay window 0 to 30 days (default 7), enforced by our hourly purge, not Cloudflare's `deleteRecordingAfterDays` | ADR 0034 decision 2 |
| One secret `CloudflareStream`; unset, empty or `off` means video off | ADR 0034 decision 3; `registry.ts` |
| Platform flag `community.video.available` must also be on | `registry.ts`; `packages/academorix/api/src/flags.ts` |
| Cleanup (delete, end stream, erasure) works on the secret alone, so video can always be removed | `registry.ts` `videoCleanupProvider` |
| Our backend for the UAE runs in the region; Stream does not | `apps/academorix/docs/src/internal/runbooks/cloudflare-stream-setup.md` (Data residency); `apps/academorix/docs/src/internal/policies/dpia-academy-community.md` risks 6 and 11 |
| Open in the DPIA: Cloudflare's terms for Stream not read; where Stream stores and delivers not confirmed; how long a deleted video is kept not known | `apps/academorix/docs/src/internal/policies/dpia-academy-community.md` risk 6 |

Not in the letter on purpose: the account id, the customer code, any key or token. They are not needed for these
questions.

TO CONFIRM: which production region we name in the letter. The letter says "the UAE". Production runs in an interim
region until the AWS UAE move (ACA-96) is done. If counsel prefers, add "or the Gulf region our production runs in".

## Part C: what we do with the reply

| Cloudflare's answer to question 1 | What follows |
|---|---|
| **Yes**, stored video can be pinned to the UAE, and questions 2 to 4 keep delivery and processing in the region | Owner records the residency decision on ACA-948. Then: the DPIA (`dpia-academy-community.md`, risks 6 and 11) is updated and signed; the privacy notice names Cloudflare as processor of video; the real-account smoke test in `apps/academorix/docs/src/internal/runbooks/cloudflare-stream-setup.md` passes; only then may the flag go on |
| **Yes, but** processing or delivery leaves the region | Counsel decides if this is a transfer that needs consent or a contract. Video stays off until the owner accepts in writing |
| **No** | Video stays off for UAE academies. The DPIA keeps risk 11 as is. A provider in the region is a separate decision (ADR 0034 lists the options) |
| No reply | Video stays off. Ask again after 30 days |
