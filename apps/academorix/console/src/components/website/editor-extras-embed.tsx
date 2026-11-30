import type { PictogramName } from "@academorix/brand/pictograms";
import {
  embedLinkProblem,
  SITE_BLOCK_LIMITS,
  SITE_EMBED_KINDS,
  SITE_LIMITS,
  type SiteEmbedKind,
  type SiteText,
} from "@academorix/domain";
import { CircleExclamation } from "@gravity-ui/icons";
import { FieldError, Input, Label, TextField } from "@heroui/react";

import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { LangText, type LangProps } from "./fields";
import { LibraryCard } from "./library-card";

/*
 * Blocks from other services, vetted (canvas EditorEmbedBlocks): Video, Download, Map link and
 * Social post. Each block is drawn by us from a link, its picture copied at publish, so no outside
 * script ever runs on the academy's site; custom code is not offered at all. Pasted embed code is
 * recognised and refused with what to paste instead (`embedLinkProblem` in the domain, the same
 * check the server's document validation runs).
 *
 *   EmbedLibraryGroup   the section library's "From other services" cards and the notice
 *   EmbedLinkField      a block's link field with the embed-code refusal
 *   EmbedBlockFields    a block's settings: its link and its title per language (80 characters)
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
  kinds = SITE_EMBED_KINDS,
}: {
  onChoose: (kind: SiteEmbedKind) => void;
  /** The page has the most sections it may have. */
  isFull: boolean;
  /** The blocks to show (a search narrows them); all four by default. */
  kinds?: readonly SiteEmbedKind[];
}) {
  const t = useT();
  return (
    <section aria-labelledby="library-embed" className="flex flex-col gap-2">
      <h3
        className="type-caption font-semibold! tracking-wide text-muted uppercase"
        id="library-embed"
      >
        {t("console.website.embed.group")}
      </h3>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {kinds.map((kind) => (
          <li key={kind} className="flex">
            <LibraryCard
              help={t.dynamic(`console.website.embed.${kind}Help`, "")}
              isDisabled={isFull}
              live={false}
              name={t.dynamic(`console.website.embed.${kind}`, kind)}
              pictogram={EMBED_PICTOGRAM[kind]}
              onPress={() => onChoose(kind)}
            />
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
    <TextField
      isInvalid={!!problem}
      maxLength={SITE_LIMITS.url}
      value={value}
      onChange={(v) => onChange(v.trim())}
    >
      <Label>{t.dynamic(`console.website.embed.${kind}Link`, kind)}</Label>
      <Input className="font-mono" inputMode="url" />
      <FieldError className="flex items-center gap-1.5">
        <CircleExclamation aria-hidden className="size-4 shrink-0" />
        {problem}
      </FieldError>
    </TextField>
  );
}

/**
 * A link block's settings (video, map link, social post): its link with the embed-code refusal and
 * its title per language (80 characters, "31 / 80"). A download picks its PDF elsewhere.
 */
export function EmbedBlockFields({
  kind,
  link,
  title,
  onLink,
  onTitle,
  ...lp
}: LangProps & {
  kind: Exclude<SiteEmbedKind, "download">;
  link: string;
  title: SiteText | undefined;
  onLink: (value: string) => void;
  onTitle: (value: SiteText) => void;
}) {
  const t = useT();
  return (
    <div className="grid gap-4">
      <EmbedLinkField kind={kind} value={link} onChange={onLink} />
      <LangText
        {...lp}
        label={t("console.website.embed.title")}
        maxLength={SITE_BLOCK_LIMITS.blockTitle}
        value={title}
        onChange={onTitle}
      />
    </div>
  );
}
