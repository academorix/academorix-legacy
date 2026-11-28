import { useTrack } from "@academorix/analytics/react";
import {
  isPortraitMarked,
  PORTRAIT_MARK_LABEL_KEY,
  type PortraitProvenance,
} from "@academorix/domain";
import { Button, Popover } from "@heroui/react";
import { clsx } from "clsx";

import { AiMark } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { formatDate } from "../format";

/*
 * Media day (MD-6): the "AI-made portrait" mark. Every studio portrait shows it wherever it appears;
 * it is not a setting and nobody can switch it off. The mark is the Academorix AI mark plus words
 * (never colour alone, never a sparkle), and it opens the provenance: how it was made, with what and
 * when. The provenance carries no name, file or id (`portraitProvenance` in @academorix/domain).
 */
export function AiMadeMark({ mark, className }: { mark: PortraitProvenance; className?: string }) {
  const t = useT();
  const track = useTrack();
  return (
    <Popover
      onOpenChange={(open) => {
        if (open) track("media_day_mark_opened", { surface: "console" });
      }}
    >
      <Button
        aria-label={t("mediaday.mark.details")}
        className={clsx("gap-1.5", className)}
        data-slot="ai-made-mark"
        size="sm"
        variant="tertiary"
      >
        <AiMark size={12} />
        <span>{t(PORTRAIT_MARK_LABEL_KEY)}</span>
      </Button>
      <Popover.Content className="w-80 max-w-[calc(100vw-2rem)]" placement="bottom start">
        <Popover.Dialog aria-label={t("mediaday.mark.details")}>
          <div className="flex flex-col gap-3">
            <p className="inline-flex items-center gap-1.5 font-heading text-sm text-foreground">
              <AiMark size={16} />
              <span>{t(PORTRAIT_MARK_LABEL_KEY)}</span>
            </p>
            <p className="type-small text-muted">{t("mediaday.mark.body")}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 type-small">
              <dt className="text-muted">{t("mediaday.mark.method")}</dt>
              <dd className="text-foreground">{mark.method}</dd>
              <dt className="text-muted">{t("mediaday.mark.provider")}</dt>
              <dd className="text-foreground">{mark.provider}</dd>
              <dt className="text-muted">{t("mediaday.mark.madeOn")}</dt>
              <dd className="text-foreground">
                {mark.madeAt ? formatDate(mark.madeAt) : t("mediaday.mark.notYet")}
              </dd>
            </dl>
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/**
 * A studio portrait with its mark under it. No mark, no portrait: a view without the AI-made mark
 * is refused with words, and the image is never drawn. The image itself only exists once the
 * service hands out a signed link (`resultUrl`, null until the consent and approval rows allow it).
 */
export function MarkedPortrait({
  portrait,
  name,
  className,
}: {
  portrait: { mark?: Partial<PortraitProvenance> | null; resultUrl: string | null };
  name: string;
  className?: string;
}) {
  const t = useT();
  if (!isPortraitMarked(portrait)) {
    return (
      <p className={clsx("type-small text-muted", className)} data-slot="portrait-refused">
        {t("mediaday.mark.refused")}
      </p>
    );
  }
  return (
    <figure className={clsx("flex flex-col items-start gap-2", className)}>
      {portrait.resultUrl ? (
        <img
          alt={t("mediaday.mark.alt", { name })}
          className="aspect-[3/4] w-full max-w-60 rounded-xl bg-surface-secondary object-cover"
          src={portrait.resultUrl}
        />
      ) : null}
      <figcaption>
        <AiMadeMark mark={portrait.mark} />
      </figcaption>
    </figure>
  );
}
