import { newIdempotencyKey } from "../core/idempotency";
import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for the integrations lane: calendar sync state, a calendar feed's public
 * ICS download, and share links. Spread into `SCENARIOS` (contract-scenarios.ts). Writes create
 * a feed / a link each run (the link is revoked again); ids come from earlier reads.
 */

export const INTEGRATION_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-calendar",
    persona: "owner",
    async run(api) {
      await api.me();
      const calendarSync = await api.calendarSync();
      const list = await api.calendarFeeds();
      const option = list.options.find((o) => !o.feedId) ?? list.options[0];
      if (!option) throw new Error("no calendar feed option for the owner");
      const created = await api.createCalendarFeed({
        idempotencyKey: newIdempotencyKey(),
        owner: option.owner,
      });
      // `<base>/feeds/<feedId>/<token>.ics` — the token is the credential, no session needed.
      const [feedId, file] = new URL(created.url).pathname.split("/").slice(-2);
      const calendarFeedIcs = await api.calendarFeedIcs({
        feedId: feedId as typeof created.feed.id,
        token: file!.replace(/\.ics$/, ""),
      });
      return { calendarSync, createCalendarFeed: created, calendarFeedIcs };
    },
  },
  {
    name: "owner-shares",
    persona: "owner",
    async run(api) {
      await api.me();
      const athletes = await api.adminAthletes({});
      const templates = await api.awardTemplates();
      let link: Awaited<ReturnType<typeof api.createShareLink>> | null = null;
      let why = `${templates.length} templates`;
      // Sharing needs the athlete's photo consent: take the first athlete whose award shares.
      // An award is the subject (a card needs recorded skill values the seed doesn't have).
      for (const row of athletes.slice(0, 40)) {
        const given = (await api.awards({ athleteId: row.athlete.id })).find((x) => !x.revokedAt);
        const awardId =
          given?.id ??
          (templates[0]
            ? await api
                .issueAward({
                  idempotencyKey: newIdempotencyKey(),
                  templateId: templates[0].id,
                  athleteId: row.athlete.id,
                  level: templates[0].levels[0] ?? null,
                  period: new Date().toISOString().slice(0, 7),
                })
                .then((x) => x.id)
                .catch((e: unknown) => ((why = `issue: ${String(e)}`), null))
            : null);
        if (!awardId) continue;
        link = await api
          .createShareLink({
            idempotencyKey: newIdempotencyKey(),
            kind: "award",
            locale: "en",
            awardId,
          })
          .catch((e: unknown) => ((why = `share: ${String(e)}`), null));
        if (link) break;
      }
      if (!link) throw new Error(`no athlete with consent to share an award (${why})`);
      const publicShare = await api.publicShare(link.token);
      const revokeShareLink = await api.revokeShareLink({
        idempotencyKey: newIdempotencyKey(),
        token: link.token,
      });
      return { createShareLink: link, publicShare, revokeShareLink };
    },
  },
];
