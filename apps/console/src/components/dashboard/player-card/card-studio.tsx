import { useT } from "@/components/i18n/i18n";
import { EmptyState } from "@/components/platform/empty-state";
import { usePlayerCardSettings } from "@academorix/api/react";
import { applyCardSettings, type Tier } from "@academorix/domain";
import { Skeleton } from "@heroui/react";
import { useMemo, useState } from "react";

import { FitSegment } from "../layout/fit-segment";
import { EnumCombobox } from "../pickers";
import { useSportList } from "../refine";
import { ViewOnlyNote } from "../structure-kit";
import { ErrorNote, Panel } from "../ui";
import { CardNumbersSetting } from "./card-numbers-setting";
import { sampleCard, sampleTiers } from "./card-sample";
import { CardTierLadder } from "./card-tier-ladder";
import { PlayerCardPreview } from "./player-card-preview";

/*
 * CardStudio: the academy's player-card settings with a live preview. Pick a sport and see the
 * card of every tier it has, made from sample values (never a real child); the numbers-by-age
 * rule applies to the preview exactly as the server applies it to a real card
 * (`applyCardSettings`). The layout and stats come from `SportConfig.card`; nothing here names a
 * sport. A card "style" setting has no field in `CardSettings` yet (owed to the service).
 *
 * `compact` is the Settings › Sports embed: the numbers rule and one sample card, no tier ladder.
 */

/** A fixed fictional id: the sample athlete's character is the same on every card and every visit. */
const SAMPLE_SEED = "ath_studio_sample_01";

type PreviewAge = "older" | "younger";

export function CardStudio({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const settings = usePlayerCardSettings();
  const sports = useSportList();
  const enabled = useMemo(() => sports.data?.sports.filter((s) => s.enabled) ?? [], [sports.data]);
  const [picked, setPicked] = useState<string | null>(null);
  const [previewAge, setPreviewAge] = useState<PreviewAge>("younger");

  const sportKey =
    picked && enabled.some((s) => s.sportKey === picked) ? picked : (enabled[0]?.sportKey ?? null);
  const limit = settings.data?.settings.hideNumbersUnderAge ?? null;
  const canManage = settings.data?.canManage ?? false;

  return (
    <div className="flex flex-col gap-6">
      <Panel
        action={settings.data && !canManage ? <ViewOnlyNote /> : null}
        description={t("console.playerCard.studio.description")}
        title={t("console.sportsSettings.playerCard")}
      >
        {settings.isError ? (
          <ErrorNote error={settings.error} onRetry={() => void settings.refetch()} />
        ) : !settings.data ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <CardNumbersSetting canManage={canManage} limit={limit} />
        )}
      </Panel>
      <section
        aria-label={t("console.playerCard.studio.previewTitle")}
        className="flex flex-col gap-4 rounded-surface border border-separator bg-surface p-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="type-h3">{t("console.playerCard.studio.previewTitle")}</h3>
            <p className="type-small text-muted">{t("console.playerCard.studio.previewHelp")}</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {limit !== null ? (
              <FitSegment
                ariaLabel={t("console.playerCard.studio.previewAs")}
                options={[
                  {
                    id: "younger",
                    label: t("console.playerCard.studio.younger", { age: limit }),
                  },
                  { id: "older", label: t("console.playerCard.studio.older", { age: limit }) },
                ]}
                value={previewAge}
                onChange={setPreviewAge}
              />
            ) : null}
            {enabled.length > 1 ? (
              <EnumCombobox
                className="w-52"
                label={t("console.playerCard.studio.sport")}
                options={enabled.map((s) => ({ id: s.sportKey, label: s.name }))}
                value={sportKey}
                onChange={(id) => id && setPicked(id)}
              />
            ) : null}
          </div>
        </div>
        {sports.isError ? (
          <ErrorNote error={sports.error} onRetry={() => void sports.refetch()} />
        ) : !sports.data ? (
          <Skeleton className="h-96 w-full" />
        ) : sportKey === null ? (
          <EmptyState
            className="py-6"
            pictogram="symbol"
            title={t("console.playerCard.studio.noSports")}
            why={t("console.playerCard.studio.noSportsWhy")}
          />
        ) : (
          <Samples
            age={previewAge === "younger" && limit !== null ? limit - 1 : (limit ?? 18)}
            compact={compact}
            limit={limit}
            sportKey={sportKey}
          />
        )}
      </section>
      {compact ? null : <CardTierLadder />}
    </div>
  );
}

/** One sample card per tier the sport has, the academy's numbers rule applied for `age`. */
function Samples({
  sportKey,
  limit,
  age,
  compact,
}: {
  sportKey: string;
  limit: number | null;
  age: number;
  compact: boolean;
}) {
  const t = useT();
  const athlete = {
    firstName: t("console.playerCard.studio.sampleFirst"),
    lastName: t("console.playerCard.studio.sampleLast"),
  };
  const tiers = sampleTiers(sportKey);
  const shown: readonly (Tier | null)[] = compact
    ? [tiers[Math.min(2, tiers.length - 1)] ?? null]
    : tiers;
  const cards = shown.map((tier) => {
    const card = sampleCard(sportKey, tier, athlete);
    return { tier, card: applyCardSettings(card, { hideNumbersUnderAge: limit }, age) };
  });
  return (
    <>
      <ul className="m-0 flex list-none flex-wrap justify-center gap-4 p-0">
        {cards.map(({ tier, card }) => (
          <li key={tier ?? "untiered"}>
            <PlayerCardPreview
              card={card}
              portrait={{ kind: "silhouette", reason: "no_photo" }}
              seed={SAMPLE_SEED}
            />
          </li>
        ))}
      </ul>
      {tiers[0] === null ? (
        <p className="type-small text-center text-muted">
          {t("console.playerCard.studio.noTiers")}
        </p>
      ) : null}
    </>
  );
}
