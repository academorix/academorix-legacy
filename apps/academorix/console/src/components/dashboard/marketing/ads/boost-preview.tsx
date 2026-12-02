import type { BoostPicture } from "@academorix/api";
import { ChevronRight, Megaphone, Picture } from "@gravity-ui/icons";
import { useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { ViewSegment } from "../../layout/view-segment";
import { boostPreview, type BoostFlowValues, type PreviewPicture } from "./ads-model";

/*
 * The live preview beside the New boost drawer (boards BoostFlowP1, BoostFlowP2; ui.md 5g.5): the
 * advert as it is typed, posted as the academy's Facebook Page, on Facebook's feed or Instagram's.
 * Words only for the two places (no Meta, Facebook or Instagram mark). A picture whose consent check
 * fails is never drawn here: the preview says to choose one that passes. Meta lays the advert out
 * for each place it shows, so the preview is a guide, and says so.
 */

type Placement = "facebook" | "instagram";

interface Props {
  values: BoostFlowValues;
  pictures: readonly BoostPicture[];
  /** The Facebook Page the advert is posted as. */
  pageName: string;
}

export function BoostPreview({ values, pictures, pageName }: Props) {
  const t = useT();
  const [placement, setPlacement] = useState<Placement>("facebook");
  const m = boostPreview(values, pictures);
  const headline = m.headline || t("marketing.ads.preview.headlineEmpty");
  const text = m.text || t("marketing.ads.preview.textEmpty");
  return (
    <div className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{t("marketing.ads.preview.title")}</h2>
          <p className="type-small text-muted">{t("marketing.ads.preview.helper")}</p>
        </div>
        <ViewSegment<Placement>
          ariaLabel={t("marketing.ads.preview.placement")}
          options={[
            { id: "facebook", label: t("marketing.ads.preview.facebook") },
            { id: "instagram", label: t("marketing.ads.preview.instagram") },
          ]}
          size="sm"
          value={placement}
          onChange={setPlacement}
        />
      </div>
      <article
        aria-label={t("marketing.ads.preview.title")}
        className="mx-auto w-full max-w-sm overflow-hidden rounded-surface border border-separator bg-surface"
      >
        <header className="flex items-center gap-2.5 px-3 py-2.5">
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-soft-foreground"
          >
            <Megaphone className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="type-small block truncate font-semibold" dir="auto">
              {pageName}
            </span>
            <span className="type-caption block text-muted">
              {t("marketing.ads.preview.sponsored")}
            </span>
          </span>
        </header>
        {placement === "facebook" ? (
          <>
            <p
              className="type-small whitespace-pre-line px-3 pb-2.5 [overflow-wrap:anywhere]"
              dir="auto"
            >
              {text}
            </p>
            <AdPicture picture={m.picture} shape="aspect-[1.91/1]" />
            <div className="flex items-center gap-3 bg-surface-secondary px-3 py-2.5">
              <span className="min-w-0 flex-1">
                {m.host ? (
                  <span className="type-caption block truncate text-muted" dir="ltr">
                    {m.host}
                  </span>
                ) : null}
                <span
                  className="type-small block font-semibold [overflow-wrap:anywhere]"
                  dir="auto"
                >
                  {headline}
                </span>
              </span>
              <span className="type-small shrink-0 rounded-control border border-separator bg-surface px-3 py-1.5 font-semibold">
                {t("marketing.ads.preview.cta")}
              </span>
            </div>
          </>
        ) : (
          <>
            <AdPicture picture={m.picture} shape="aspect-square" />
            <div className="flex items-center justify-between gap-3 border-b border-separator px-3 py-2.5">
              <span className="type-small font-semibold">{t("marketing.ads.preview.cta")}</span>
              <ChevronRight aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
            </div>
            <p className="type-small px-3 py-2.5 [overflow-wrap:anywhere]" dir="auto">
              <span className="font-semibold">{pageName}</span> {text}
            </p>
          </>
        )}
      </article>
      <p className="type-caption mx-auto max-w-sm text-muted">{t("marketing.ads.preview.note")}</p>
    </div>
  );
}

function AdPicture({ picture, shape }: { picture: PreviewPicture; shape: string }) {
  const t = useT();
  if (picture.kind === "shown" && picture.url)
    return (
      <img
        alt={t("marketing.ads.preview.pictureAlt")}
        className={`${shape} w-full object-cover`}
        src={picture.url}
      />
    );
  const words =
    picture.kind === "none"
      ? t("marketing.ads.preview.pictureNext")
      : picture.kind === "blocked"
        ? t("marketing.ads.preview.pictureBlocked")
        : null;
  return (
    <span
      className={`${shape} flex w-full flex-col items-center justify-center gap-2 bg-surface-secondary px-6 text-center`}
    >
      <Picture aria-hidden className="size-6 text-muted" />
      {words ? <span className="type-small text-muted">{words}</span> : null}
    </span>
  );
}
