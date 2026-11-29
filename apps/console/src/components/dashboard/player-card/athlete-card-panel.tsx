import { useT } from "@/components/i18n/i18n";
import { ErrorState } from "@/components/platform/error-state";
import { DisclosureSection } from "@/components/platform/disclosure-section";
import type { AdminAthleteDetail } from "@academorix/api";
import { useCardPortrait, usePlayerCardExtras } from "@academorix/api/react";
import { buildPlayerCard, cardHistory, type AttributeValues } from "@academorix/domain";
import { Button, Skeleton } from "@heroui/react";
import { useMemo, useState } from "react";

import { AssessmentEntry } from "./assessment-entry";
import { AttributeRadar } from "./attribute-radar";
import { CardAvatarControl } from "./card-avatar";
import { CardAwardSpecial } from "./card-award-special";
import { CardBack } from "./card-back";
import { defaultSpecial, dressCard, noPhotoReason, portraitUri } from "./card-dress";
import { CardFamilyPreview } from "./card-family-preview";
import { CardFlip } from "./card-flip";
import { CardShare } from "./card-share";
import { CARD_BOX_H, CARD_BOX_W } from "./card-size";
import { CardSpecialsRail } from "./card-specials-rail";
import { tierName } from "./card-words";
import { PlayerCardPreview } from "./player-card-preview";

type AdminEnrollment = AdminAthleteDetail["enrollments"][number];

/**
 * Drop-in for the athlete profile drawer (placed by the athletes-console owner): the player card
 * on its stage (a flip card: front and back), the attribute radar, the special cards, share, the
 * stylised avatar, the family's view and, when `canAssess`, the per-sport assessment entry: for one
 * enrollment. History across seasons comes from the detail's own enrollments of that sport.
 *
 * What the card may show comes from the server's answer (`usePlayerCardExtras`): hidden numbers, the
 * consent-checked portrait, the special cards. While that answer is loading or failed the card is
 * tier only, and the athlete's profile photo is never a fallback (`dressCard`, `portraitUri`).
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
  detail: Pick<AdminAthleteDetail, "athlete" | "enrollments" | "age">;
  enrollment: AdminEnrollment;
  canAssess?: boolean;
  /** Values a coach already approved (e.g. accepted Footbar deltas). */
  suggested?: AttributeValues;
}) {
  const t = useT();
  // The stylised avatar (row 12.25), consent applied by the server, replaces the photo on the card.
  const extras = usePlayerCardExtras(detail.athlete.id);
  const x = extras.data;
  const portrait = useCardPortrait(x);
  const photoUrl = portraitUri(portrait);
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
  // A junior's overall is relative to the team's age group: the card says which ("U10").
  const ratedAgainst = buildPlayerCard({
    sportKey: enrollment.sportKey,
    values: {},
    athlete,
    ageGroup: enrollment.team.ageGroup,
  }).ratedAgainst;
  const card = current
    ? { ...current.card, ratedAgainst: current.card.ratedAgainst ?? ratedAgainst }
    : buildPlayerCard({
        sportKey: enrollment.sportKey,
        values: enrollment.attributes,
        athlete,
        group: enrollment.team.name,
        season: enrollment.seasonName,
        ageGroup: enrollment.team.ageGroup,
      });

  // The special cards of this sport; the newest dresses the card until a person chooses.
  const specials = useMemo(
    () => (x?.specials ?? []).filter((s) => s.sportKey === enrollment.sportKey),
    [x?.specials, enrollment.sportKey],
  );
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const special =
    picked === undefined
      ? defaultSpecial(specials)
      : (specials.find((s) => s.id === picked) ?? null);
  const dressed = dressCard(card, x, special);
  const [awarding, setAwarding] = useState(false);
  const name = `${detail.athlete.firstName} ${detail.athlete.lastName}`;
  const noPhoto = noPhotoReason(portrait);
  const canAward = x?.can.awardSpecial ?? false;

  return (
    <section
      aria-label={t("console.playerCard.cardOf", { sport: card.sportName })}
      className="flex flex-col gap-6"
    >
      {extras.isError ? (
        <ErrorState error={extras.error} onRetry={() => void extras.refetch()} />
      ) : null}
      <div className="flex flex-col gap-4 rounded-surface border border-separator bg-surface p-6">
        <div className="flex flex-wrap items-start justify-center gap-6">
          {extras.isPending ? (
            <Skeleton
              aria-label={t("mobile.playerCard.enrollment.loading")}
              className="max-w-full"
              style={{ width: CARD_BOX_W, height: CARD_BOX_H }}
            />
          ) : (
            <CardFlip
              back={
                <CardBack
                  card={dressed}
                  history={history}
                  hideNumbersUnderAge={x?.hideNumbersUnderAge ?? null}
                  season={x?.season ?? null}
                  specials={specials}
                />
              }
              front={
                <PlayerCardPreview
                  card={dressed}
                  character={detail.athlete.avatar}
                  portrait={portrait}
                  seed={detail.athlete.id}
                />
              }
            />
          )}
          <div className="min-w-64 flex-1">
            <AttributeRadar card={dressed} />
          </div>
        </div>
        {noPhoto === "no_consent" ? (
          <p className="type-small text-center text-muted">
            {t("mobile.playerCard.enrollment.noPhotoConsent")}
          </p>
        ) : null}
        {x?.numbersHidden && x.hideNumbersUnderAge !== null ? (
          <p className="type-small text-center text-muted">
            {t("mobile.playerCard.enrollment.tierOnly", { age: x.hideNumbersUnderAge })}
          </p>
        ) : null}
        {/* One main action per view (L10): the assessment form, when shown, owns the key. */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {canAward ? (
            <Button
              aria-label={t("mobile.playerCard.enrollment.awardA11y", { name })}
              className="min-h-11 sm:min-h-8"
              size="sm"
              variant={canAssess ? "secondary" : "primary"}
              onPress={() => setAwarding(true)}
            >
              {t("mobile.playerCard.enrollment.award")}
            </Button>
          ) : null}
          <CardShare
            age={detail.age}
            athleteId={detail.athlete.id}
            card={card}
            extras={x}
            primary={!canAward && !canAssess}
            special={special}
            sportKey={enrollment.sportKey}
          />
        </div>
      </div>
      <CardSpecialsRail selectedId={special?.id ?? null} specials={specials} onSelect={setPicked} />
      {canAssess ? (
        <AssessmentEntry
          athlete={athlete}
          photoUrl={photoUrl}
          canAssess
          enrollment={enrollment}
          suggested={suggested}
        />
      ) : null}
      {x ? <CardAvatarControl character={detail.athlete.avatar} name={name} x={x} /> : null}
      <DisclosureSection title={t("console.playerCard.family.title")}>
        <div className="p-3">
          <CardFamilyPreview
            age={detail.age}
            card={card}
            extras={x}
            character={detail.athlete.avatar}
            embedded
            portrait={portrait}
            seed={detail.athlete.id}
            special={special}
          />
        </div>
      </DisclosureSection>
      {history.length > 1 ? (
        <ol
          aria-label={t("mobile.playerCard.history")}
          className="m-0 flex list-none flex-wrap gap-3 p-0 type-small"
        >
          {history.map((h) => (
            <li key={h.seasonId} className="rounded-surface border border-border px-3 py-2">
              <div className="font-semibold">{h.seasonName}</div>
              <div className="text-muted">
                {h.card.tier ? tierName(t, h.card.tier) : "—"}
                {h.evolved
                  ? ` · ${t("console.playerCard.evolvedFrom", { from: tierName(t, h.evolved.from) })}`
                  : ""}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      <CardAwardSpecial
        athleteId={detail.athlete.id}
        athleteName={name}
        isOpen={awarding}
        sportKey={enrollment.sportKey}
        onClose={() => setAwarding(false)}
      />
    </section>
  );
}
