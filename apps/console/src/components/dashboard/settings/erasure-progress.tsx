import { CircleCheck } from "@gravity-ui/icons";

import { useI18n } from "@/lib/i18n";

import { formatDate } from "../format";
import { erasureStages } from "./erasure-model";

/**
 * The closure's stages with the dates the server gave. Colour is never the only signal: each
 * stage carries a word for its state. Receipts and the certificate of erasure are not shown
 * because the server does not answer them yet.
 */
export function ErasureProgress({
  closure,
}: {
  closure: { status: string; closingAt: string | null; eraseAfter: string | null };
}) {
  const { t } = useI18n();
  const stages = erasureStages(closure);
  if (!stages) return null;
  return (
    <ol aria-label={t("console.settings.privacy.erasure.label")} className="space-y-2">
      {stages.map((s) => (
        <li key={s.key} className="flex min-h-11 items-center gap-3">
          <CircleCheck
            aria-hidden
            className={s.state === "done" ? "size-4 text-success" : "size-4 text-muted"}
          />
          <span className="type-small text-foreground">
            {t(`console.settings.privacy.erasure.stage.${s.key}`)}
            {s.at ? ` · ${formatDate(s.at)}` : ""}
          </span>
          <span className="type-small text-muted ms-auto">
            {t(`console.settings.privacy.erasure.state.${s.state}`)}
          </span>
        </li>
      ))}
    </ol>
  );
}
