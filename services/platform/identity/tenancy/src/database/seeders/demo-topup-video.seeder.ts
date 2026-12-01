import { ai, competitions as competition, config, files, tenancy, video_analysis } from "~encore/clients";

import { TOP_UP_OWNERS } from "#lib/seed/top-up-content";
import type { DemoSeedContext } from "./demo-world-context.seeder";

/*
 * The demo top-up of match video analysis (vision/video-analysis; platform/service-kit/seed/top-up.ts): ONE
 * analysed match per academy that has a played fixture of its own team, run end to end through the
 * service's own endpoints as the team's head coach (or the academy owner): create the match, ask for
 * the signed upload, put a tiny placeholder file in each part (2048 zero bytes, NOT footage: nothing of a
 * match, a person or a frame exists anywhere), mark it uploaded. The service's local fake runner then
 * answers with its canned result (`VIDEO_FAKE_RESULT_V1`: tracks, events, metrics), so the match ends
 * in review exactly as a real one would, with identities suggested only among consented athletes.
 * No GPU, no outside provider, no cost: the fake is never metered.
 *
 *   - skipped, with the reason, where the video module is off for the academy (`video.analysis`; on
 *     in staging by default), where Academorix AI is off for it (the analysis gate asks the academy's
 *     own AI switch and accepted notice, which the top-up never flips: the owner does, in Settings > AI,
 *     then the top-up is run again), or where no fixture of its own team has been played;
 *   - skipped where the global runner flag `video.analysis.runner` is not "fake" (never a real,
 *     metered job on a placeholder);
 *   - skipped, per academy, where the academy already holds any match or analysis run (a rerun does
 *     nothing, and a coach's own match is never adopted or joined by a second one);
 *   - never deletes, never updates a match.
 */

const PLACEHOLDER_BYTES = 2048;

export async function seedVideoTopUp(ctx: DemoSeedContext): Promise<string> {
  const ownerEmail = TOP_UP_OWNERS[ctx.slug] ?? TOP_UP_OWNERS.elite!;
  const owner = ctx.as(ownerEmail, [["owner", ctx.rootPath]]);
  if (!ctx.userId(ownerEmail))
    return `skipped: the academy's owner (${ownerEmail}) is not a member`;

  const flag = await config.capabilityFlag({ key: "video.analysis" }, owner);
  if (!flag.on)
    return "skipped: match video analysis is off for this academy (flag `video.analysis`; on in staging by default)";
  // Never a metered job: only the local fake runner answers a top-up match (the global flag
  // `video.analysis.runner`, "fake" by default; "batch" would start a real GPU job on a placeholder).
  const runner = (
    await config.capabilityText({ key: "video.analysis.runner" }, owner)
  ).value.trim();
  if (runner !== "fake")
    return `skipped: the video runner is "${runner.slice(0, 20) || "unset"}", not "fake" (flag \`video.analysis.runner\`); the top-up never starts a real, metered job: set it to "fake" for the run, then back`;
  const avail = await ai.availability(owner);
  if (!avail.on)
    return `skipped: Academorix AI is off for this academy (${avail.reason ?? "off"}); the owner switches it on in Settings > AI, then run the top-up again`;

  // Per academy: any match this academy already has (finished, waiting for its upload or analysis, a
  // coach's own) leaves video alone: the top-up adds none beside it and never adopts one.
  const have = new Map(
    (await video_analysis.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
      t.table,
      t.rows,
    ]),
  );
  const matches = have.get("video_matches") ?? 0;
  if (matches > 0 || (have.get("video_jobs") ?? 0) > 0)
    return `skipped: the academy already holds ${matches} video match(es) or analysis runs; the top-up adds none beside them and never adopts one`;

  // The first played fixture of our own team, oldest first.
  const { competitions } = await competition.competitions({}, owner);
  const played: { id: string; teamId: string; startsAt: string }[] = [];
  for (const c of competitions) {
    const { fixtures } = await competition.fixtures({ competitionId: c.id, oursOnly: true }, owner);
    // A bye is "completed" too, with no opponent and no result: only a match with a result counts.
    for (const f of fixtures)
      if (f.status === "completed" && f.away && f.result && f.team && f.ourSide && f.canEnterResult)
        played.push({ id: f.id, teamId: f.team.id, startsAt: f.startsAt });
  }
  played.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const fixture = played[0];
  if (!fixture) return "skipped: no fixture of the academy's own team has been played yet";

  // The team's head coach starts it, when they have a login here; the owner otherwise.
  const { teams } = await tenancy.structureTeams(owner);
  const team = teams.find((t) => t.teamId === fixture.teamId);
  const { staff } = await tenancy.adminStaff(owner);
  const head = team?.coaches.find((c) => c.role === "head_coach") ?? team?.coaches[0];
  const headEmail = head
    ? staff.find((x) => x.staff.userId === head.userId)?.email.toLowerCase()
    : undefined;
  const as =
    team && headEmail && ctx.userId(headEmail)
      ? ctx.as(headEmail, [["head_coach", team.scopePath]])
      : owner;

  let match = await video_analysis.createVideoMatch(
    { idempotencyKey: ctx.key("video", "match", fixture.id), fixtureId: fixture.id },
    as,
  );
  if (match.videoState === "none") {
    const up = await video_analysis.requestMatchUpload(
      {
        idempotencyKey: ctx.key("video", "upload", fixture.id),
        id: match.id,
        name: "match-placeholder.mp4",
        mime: "video/mp4",
        sizeBytes: PLACEHOLDER_BYTES,
      },
      as,
    );
    for (const p of up.parts)
      await files.seedDemoUpload({
        uploadUrl: p.url,
        mime: "video/mp4",
        base64: Buffer.alloc(p.sizeBytes).toString("base64"),
      });
  }
  match = await video_analysis.matchUploaded(
    { idempotencyKey: ctx.key("video", "uploaded", fixture.id), id: match.id },
    as,
  );
  return (
    `1 match run (${match.status}): ${match.counts.tracks} tracks of our side, ` +
    `${match.counts.toConfirm} suggested for the coach to confirm, job ${match.job?.status ?? "none"}`
  );
}
