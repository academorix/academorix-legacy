import { useT } from "@/lib/i18n";
import type { AdminAthleteDetail } from "@academorix/api";
import { useCardPortrait, usePlayerCardExtras } from "@academorix/api/react";
import { buildPlayerCard, cardHistory, type AttributeValues } from "@academorix/domain";
import { useMemo } from "react";

import { AssessmentEntry } from "./assessment-entry";
import { AttributeRadar } from "./attribute-radar";
import { CardAvatarControl } from "./card-avatar";
import { FlipCard } from "./flip-card";

type AdminEnrollment = AdminAthleteDetail["enrollments"][number];

/**
 * Drop-in for the athlete profile drawer (placed by the athletes-console owner): the holo card
 * preview, the attribute radar and, when `canAssess`, the per-sport assessment entry — for one
 * enrollment. History across seasons comes from the detail's own enrollments of that sport.
 *
 * `canAssess` must come from the server (e.g. a future `AdminAthleteDetail.can.assess`);
 * today only a team's coaches may assess and the API refuses anyone else.
 */
export function AthleteCardPanel({
  detail,
  enrollment,
  canAssess = false,
  suggested,
}: {
  detail: Pick<AdminAthleteDetail, "athlete" | "enrollments">;
  enrollment: AdminEnrollment;
  canAssess?: boolean;
  /** Values a coach already approved (e.g. accepted Footbar deltas). */
  suggested?: AttributeValues;
}) {
  const t = useT();
  // The stylised avatar (row 12.25), consent applied by the server, replaces the photo on the card.
  const extras = usePlayerCardExtras(detail.athlete.id);
  const portrait = useCardPortrait(extras.data);
  // The athlete's face is their drawn character only (owner: one style everywhere), never a
  // photo: with no stylised render the card shows no picture, as team tiles do (review of R1-85).
  const photoUrl = portrait?.kind === "avatar" ? portrait.uri : undefined;
  const athlete = { firstName: detail.athlete.firstName, lastName: detail.athlete.lastName };
  const history = useMemo(
    () =>
      cardHistory(
        enrollment.sportKey,
        athlete,
        detail.enrollments
          .filter((e) => e.sportKey === enrollment.sportKey)
          .map((e) => ({
            seasonId: e.seasonId,
            seasonName: e.seasonName,
            startsOn: e.startedOn,
            values: e.attributes,
            group: e.team.name,
          })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [detail.enrollments, enrollment.sportKey, athlete.firstName, athlete.lastName],
  );
  const current = history.find((h) => h.seasonId === enrollment.seasonId);
  const card =
    current?.card ??
    buildPlayerCard({
      sportKey: enrollment.sportKey,
      values: enrollment.attributes,
      athlete,
      group: enrollment.team.name,
      season: enrollment.seasonName,
    });

  return (
    <section
      aria-label={t("console.playerCard.cardOf", { sport: card.sportName })}
      className="flex flex-col gap-6"
    >
      {canAssess ? (
        <AssessmentEntry
          athlete={athlete}
          photoUrl={photoUrl}
          canAssess
          enrollment={enrollment}
          suggested={suggested}
        />
      ) : (
        <div className="flex flex-wrap items-start gap-6">
          <FlipCard card={card} photoUrl={photoUrl} />
          <div className="min-w-64 flex-1">
            <AttributeRadar card={card} />
          </div>
        </div>
      )}
      {extras.data?.can.makeAvatar ? (
        <CardAvatarControl
          name={`${detail.athlete.firstName} ${detail.athlete.lastName}`}
          x={extras.data}
        />
      ) : null}
      {history.length > 1 ? (
        <ol
          aria-label={t("mobile.playerCard.history")}
          className="m-0 flex list-none flex-wrap gap-3 p-0 type-small"
        >
          {history.map((h) => (
            <li key={h.seasonId} className="rounded-surface border border-border px-3 py-2">
              <div className="font-semibold">{h.seasonName}</div>
              <div className="text-muted">
                {h.card.tierLabel ?? "—"}
                {h.evolved
                  ? ` · ${t("console.playerCard.evolvedFrom", { from: h.evolved.fromLabel })}`
                  : ""}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
