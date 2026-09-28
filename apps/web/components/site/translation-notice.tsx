import { CircleInfo } from "@gravity-ui/icons";

import type { Locale } from "@/lib/i18n/locale";
import { ui } from "@/lib/i18n/ui";

/**
 * Shown above a page whose translation is incomplete — a partial Arabic stub, or the English
 * document served because no Arabic one exists yet. The English parts carry `lang="en"` from
 * the renderer's caller, so screen readers switch voice.
 */
export function TranslationNotice({ locale }: { locale: Locale }) {
  const t = ui(locale);
  return (
    <div className="border-b border-separator bg-accent-soft px-4 py-3 text-accent-soft-foreground sm:px-6 lg:px-10" role="note">
      <p className="mx-auto flex max-w-7xl items-start gap-2 text-sm">
        <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>
          <strong className="font-semibold">{t.pendingTitle}.</strong> {t.pendingBody}
        </span>
      </p>
    </div>
  );
}
