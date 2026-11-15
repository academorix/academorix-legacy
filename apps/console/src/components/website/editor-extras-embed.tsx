import type { PictogramName } from "@academorix/brand/pictograms";
import { embedLinkProblem, type SiteEmbedKind, SITE_EMBED_KINDS } from "@academorix/domain";
import { CircleExclamation } from "@gravity-ui/icons";
import { FieldError, Input, Label, TextField } from "@heroui/react";

import { Pictogram } from "@/components/dashboard/pictogram";
import { Notice } from "@/components/platform";
import { useT } from "@/lib/i18n";

/*
 * Blocks from other services, vetted (canvas EditorEmbedBlocks): Video, Download, Map link and
 * Social post. Each block is drawn by us from a link, its picture copied at publish, so no outside
 * script ever runs on the academy's site; custom code is not offered at all. Pasted embed code is
 * recognised and refused with what to paste instead (`embedLinkProblem` in the domain, the same
 * check the server's document validation runs).
 *
 *   EmbedLibraryGroup   the section library's "From other services" cards and the notice
 *   EmbedLinkField      a block's link field with the embed-code refusal
 *   EmbedBlockFields    a block's settings: its link and its title (80 characters)
 */

export const EMBED_PICTOGRAM: Record<SiteEmbedKind, PictogramName> = {
  video: "session",
  download: "report",
  map: "venue",
  social: "message",
};

/** The section library's group: one card per block and the "no custom code" notice. */
export function EmbedLibraryGroup({
  onChoose,
  isFull,
}: {
  onChoose: (kind: SiteEmbedKind) => void;
  /** The page has the most sections it may have. */
  isFull: boolean;
}) {
  const t = useT();
  return (
    <section aria-labelledby="library-embed" className="grid gap-2">
      <h4 className="type-small font-semibold" id="library-embed">
        {t("console.website.embed.group")}
      </h4>
      <ul className="grid gap-2 sm:grid-cols-2">
        {SITE_EMBED_KINDS.map((kind) => (
          <li key={kind}>
            <button
              className="flex w-full items-start gap-3 rounded-lg border border-separator bg-surface p-3 text-start outline-none hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isFull}
              type="button"
              onClick={() => onChoose(kind)}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-secondary text-mark">
                <Pictogram name={EMBED_PICTOGRAM[kind]} size={20} />
              </span>
              <span className="min-w-0">
                <span className="type-small block font-semibold">
                  {t.dynamic(`console.website.embed.${kind}`, kind)}
                </span>
                <span className="type-caption block text-muted">
                  {t.dynamic(`console.website.embed.${kind}Help`, "")}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Notice kind="info">{t("console.website.embed.noCode")}</Notice>
    </section>
  );
}

/** The refusal in the member's words (the domain's reason picks the key). */
function useLinkProblem() {
  const t = useT();
  return (kind: SiteEmbedKind, value: string): string | null => {
    const p = embedLinkProblem(kind, value);
    if (!p) return null;
    if (p.startsWith("That looks like embed code"))
      return kind === "video"
        ? t("console.website.embed.codeVideo")
        : t("console.website.embed.code");
    return t.dynamic(`console.website.embed.bad.${kind}`, p);
  };
}

/** A block's link field ("Video link"); pasted embed code is refused with what to paste instead. */
export function EmbedLinkField({
  kind,
  value,
  onChange,
}: {
  kind: Exclude<SiteEmbedKind, "download">;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const problem = useLinkProblem()(kind, value);
  return (
    <TextField isInvalid={!!problem} value={value} onChange={onChange}>
      <Label>{t.dynamic(`console.website.embed.${kind}Link`, kind)}</Label>
      <Input className="font-mono" inputMode="url" />
      <FieldError className="flex items-center gap-1.5">
        <CircleExclamation aria-hidden className="size-4 shrink-0" />
        {problem}
      </FieldError>
    </TextField>
  );
}

export const EMBED_TITLE_MAX = 80;

/** A block's settings: its link (Download picks a file elsewhere) and its title with the count. */
export function EmbedBlockFields({
  kind,
  link,
  title,
  onLink,
  onTitle,
}: {
  kind: SiteEmbedKind;
  link: string;
  title: string;
  onLink: (value: string) => void;
  onTitle: (value: string) => void;
}) {
  const t = useT();
  return (
    <div className="grid gap-4">
      {kind !== "download" ? <EmbedLinkField kind={kind} value={link} onChange={onLink} /> : null}
      <TextField maxLength={EMBED_TITLE_MAX} value={title} onChange={onTitle}>
        <span className="flex justify-between gap-3">
          <Label>{t("console.website.embed.title")}</Label>
          <span aria-hidden className="type-caption text-muted tabular-nums">
            {title.length} / {EMBED_TITLE_MAX}
          </span>
        </span>
        <Input />
      </TextField>
    </div>
  );
}
