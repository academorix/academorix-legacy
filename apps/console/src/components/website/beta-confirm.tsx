import type { SiteLocale } from "@academorix/domain";

import { useI18n, useT } from "@/lib/i18n";

import { NATIVE_LANGUAGE } from "./fields";
import { useLanguageName } from "./language-switch";
import { PublishConfirm } from "./publish-confirm";

/**
 * The one honest question about a Beta language (the platform's own Beta mark): the words were
 * translated, not yet read by a native reader. Said in the console's language; nothing the visitor
 * sees carries a Beta mark. The language chooser asks it the first time an academy turns one on;
 * Publish and Schedule ask the same question for the languages the server names when it refuses
 * a site whose Beta language was never confirmed (several languages are named in one list, with
 * each in its own script under the title).
 */
export function BetaConfirm({
  open,
  languages,
  onConfirm,
  onOpenChange,
}: {
  open: boolean;
  languages: readonly SiteLocale[];
  /** May be async: the dialog shows its spinner and stays until it resolves. */
  onConfirm: () => void | Promise<unknown>;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const name = useLanguageName();
  const { definition } = useI18n();
  const list = (items: string[]) =>
    new Intl.ListFormat(definition.catalog, { style: "long", type: "conjunction" }).format(items);
  const language = list(languages.map((l) => name(l)));
  return (
    <PublishConfirm
      isOpen={open}
      spec={
        open
          ? {
              title: t("console.website.language.beta.title", { language }),
              subtitle: languages.map((l) => NATIVE_LANGUAGE[l]).join(" · "),
              subtitlePlain: true,
              body: <p>{t("console.website.language.beta.body")}</p>,
              cancelLabel: t("console.drawer.cancel"),
              confirmLabel: t("console.website.language.beta.confirm", { language }),
              tone: "accent",
            }
          : null
      }
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
    />
  );
}
