import { notify } from "@/components/platform/notify";
import { Notice } from "@/components/platform/notice";
import { CopyValue } from "@/components/platform/copy-value";
import { useI18n } from "@/components/i18n/i18n";
import type { PlayerCardExtras, ShareLink, ShareLocale, SpecialCardView } from "@academorix/api";
import { useCreateShareLink, useRevokeShareLink } from "@academorix/api/react";
import {
  cardShareDecision,
  shareableCard,
  type Id,
  type PlayerCardView,
  type SportKey,
} from "@academorix/domain";
import { ArrowDownToLine, ArrowShapeTurnUpRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { formatDate } from "../format";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { OverlaySheet, ResourceDrawer } from "../drawer";
import { dressCard } from "./card-dress";
import { downloadCardPng, rasteriseCard, shareImage } from "./card-share-image";
import { specialLine, tierName } from "./card-words";
import { PlayerCardPreview } from "./player-card-preview";

/*
 * CardImage: share a card as a link and a picture. The server builds the public snapshot from the
 * record (a minor is "Omar K.", no group, no photo, photo consent needed, a minor cannot share their
 * own card); the console shows the rule first (`cardShareDecision`), then one main action, "Create
 * link". The picture is drawn from the SAFE card only (`shareableCard`, numbers still hidden when the
 * academy hides them, never the on-screen card, never a photo) and only when photo consent allows a
 * picture. A refusal from the server is shown as the server words it.
 */

const shareLocale = (locale: string): ShareLocale =>
  locale.startsWith("ar") ? "ar" : locale.startsWith("ru") ? "ru" : "en";

/** The button that opens the share drawer; null while the server's answer is still loading. */
export function CardShare({
  athleteId,
  sportKey,
  card,
  extras,
  special,
  age,
  primary = false,
}: {
  athleteId: Id<"athlete">;
  sportKey: SportKey;
  /** The card as built from the assessments (the share dresses it itself). */
  card: PlayerCardView;
  extras: PlayerCardExtras | undefined;
  special: SpecialCardView | null;
  age: number;
  /** The screen's one main action (no award button beside it): the key, not the flat secondary. */
  primary?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (!extras) return null;
  return (
    <>
      <Button
        className="min-h-11 sm:min-h-8"
        size="sm"
        variant={primary ? "primary" : "secondary"}
        onPress={() => setOpen(true)}
      >
        <ArrowShapeTurnUpRight aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("console.playerCard.share.open")}
      </Button>
      <OverlaySheet
        ariaLabel={t("console.playerCard.share.title")}
        isOpen={open}
        kind="card-share"
        size="md"
        onOpenChange={setOpen}
      >
        <Body
          age={age}
          athleteId={athleteId}
          card={card}
          extras={extras}
          special={special}
          sportKey={sportKey}
        />
      </OverlaySheet>
    </>
  );
}

function Body({
  athleteId,
  sportKey,
  card,
  extras,
  special,
  age,
}: {
  athleteId: Id<"athlete">;
  sportKey: SportKey;
  card: PlayerCardView;
  extras: PlayerCardExtras;
  special: SpecialCardView | null;
  age: number;
}) {
  const { t, locale } = useI18n();
  const create = useCreateShareLink();
  const revoke = useRevokeShareLink();
  const [link, setLink] = useState<ShareLink | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const decision = cardShareDecision({ age, guardianConsent: extras.photoConsent });
  const firstName = card.athleteName.trim().split(/\s+/)[0] ?? card.athleteName;
  const safe = decision.allowed
    ? shareableCard(dressCard(card, extras, special), { firstName }, decision)
    : null;

  const make = () =>
    create.mutate(
      { kind: "card", athleteId, sportKey, locale: shareLocale(locale) },
      { onSuccess: setLink, onError: (e) => notify.apiError(e) },
    );

  const download = async () => {
    if (!safe) return;
    setDrawing(true);
    try {
      const image = shareImage(safe, {
        tier: safe.tier ? tierName(t, safe.tier) : null,
        ratedAgainst:
          safe.ratedAgainst && !safe.numbersHidden
            ? t("mobile.playerCard.card.ratedAgainst", { name: safe.ratedAgainst })
            : null,
        special: safe.special ? specialLine(t, safe.special) : null,
        madeWith: t("console.playerCard.share.madeWith"),
      });
      downloadCardPng(await rasteriseCard(image));
    } catch {
      notify.danger(t("console.playerCard.share.imageFailed"));
    } finally {
      setDrawing(false);
    }
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.playerCard.share.close")}
      primary={
        decision.allowed && !link
          ? {
              label: t("console.playerCard.share.create"),
              isPending: create.isPending,
              onPress: make,
            }
          : undefined
      }
      subtitle={safe ? <bdi dir="auto">{safe.athleteName}</bdi> : undefined}
      title={t("console.playerCard.share.title")}
    >
      <div className="flex flex-col gap-5">
        {!decision.allowed ? (
          <Notice kind="info" title={t("console.playerCard.share.consentNeeded")}>
            {t("console.playerCard.share.consentNeededWhy")}
          </Notice>
        ) : (
          <>
            <p className="type-small text-muted">
              {decision.minor
                ? t("console.playerCard.share.minorNote", { name: firstName })
                : t("console.playerCard.share.adultNote")}
            </p>
            {safe ? (
              <div className="flex justify-center">
                <PlayerCardPreview card={safe} />
              </div>
            ) : null}
            {link ? (
              <div className="flex flex-col gap-3">
                <CopyValue label={t("console.playerCard.share.linkLabel")} value={link.url} />
                <p className="type-small text-muted">
                  {t("console.playerCard.share.expires", {
                    date: formatDate(link.expiresAt.slice(0, 10)),
                  })}
                </p>
                <p className="type-small">
                  <bdi dir="auto">{link.text}</bdi>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    className="min-h-11 sm:min-h-8"
                    isPending={revoke.isPending}
                    size="sm"
                    variant="danger-soft"
                    onPress={() => setRevoking(true)}
                  >
                    {t("console.playerCard.share.revoke")}
                  </Button>
                </div>
              </div>
            ) : null}
            {decision.image ? (
              <div className="flex flex-col gap-1">
                <div>
                  <Button
                    className="min-h-11 sm:min-h-8"
                    isPending={drawing}
                    size="sm"
                    variant="secondary"
                    onPress={() => void download()}
                  >
                    <ArrowDownToLine aria-hidden className="size-4" />
                    {t("console.playerCard.share.download")}
                  </Button>
                </div>
                <p className="type-caption text-muted">{t("console.playerCard.share.imageNote")}</p>
              </div>
            ) : (
              <p className="type-caption text-muted">{t("console.playerCard.share.noImage")}</p>
            )}
          </>
        )}
      </div>
      <ConfirmDialog
        isOpen={revoking}
        spec={{
          title: t("console.playerCard.share.revokeTitle", { name: firstName }),
          body: t("console.playerCard.share.revokeBody"),
          confirmLabel: t("console.playerCard.share.revoke"),
          tone: "danger",
        }}
        onConfirm={() =>
          new Promise<void>((resolve) => {
            if (!link) return resolve();
            revoke.mutate(
              { token: link.token },
              {
                onSuccess: () => {
                  setLink(null);
                  notify.success(t("console.playerCard.share.revoked"));
                  resolve();
                },
                onError: (e) => {
                  notify.apiError(e);
                  resolve();
                },
              },
            );
          })
        }
        onOpenChange={setRevoking}
      />
    </ResourceDrawer>
  );
}
