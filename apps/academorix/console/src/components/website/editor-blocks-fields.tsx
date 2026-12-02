import { useCopySiteLinkPicture } from "@academorix/api/react";
import {
  embedLinkProblem,
  socialService,
  SITE_BLOCK_LIMITS,
  SITE_LIMITS,
  SITE_V2_LIMITS,
  type SiteImage,
  type SiteLocale,
  type SiteMapSection,
  type SiteSocialSection,
  type SiteVideoSection,
} from "@academorix/domain";
import { Button, Checkbox, Label } from "@heroui/react";
import { CircleCheck, Clock } from "@gravity-ui/icons";
import { useState } from "react";

import { StatusChip, notify } from "@/components/platform";
import { useT, useTn } from "@/components/i18n/i18n";

import { EmbedBlockFields } from "./editor-extras-embed";
import { LangText, type LangProps } from "./fields";
import { FieldProblem } from "./panel-bits";
import { StoredThumb } from "./panel-pictures";

/*
 * The settings of the wave 3f section kinds (canvas EditorLibrary, EditorEmbedBlocks, SiteEvents,
 * SiteSectionsText, SiteGetApp; domain `site-blocks.ts`):
 *   video, social, map   the link with the embed-code refusal and the title (EmbedBlockFields),
 *                        a video's or post's picture copied by the server (no people in it), a
 *                        post's caption, a map's place, line and button words
 *   openday              the day, the heading, a line and up to two buttons
 *   partners             up to 12 organisations: name, logo (a picture that shows no people),
 *                        their address, and the column ("Accredited by" or "Partners")
 *   form                 which form (free trial, registration, enquiry), its words, and the
 *                        booking form's settings one press away
 *   app                  the section's words; which app and where it shows live in Website
 *                        settings, App
 * The download block (a PDF from the academy's files) is `DownloadFields` in editor-downloads.
 */

type Props<S> = LangProps & {
  section: S;
  onChange: (next: S) => void;
  locales: readonly SiteLocale[];
};

export function VideoFields({ section: s, onChange, locales: _l, ...lp }: Props<SiteVideoSection>) {
  return (
    <div className="grid gap-5">
      <EmbedBlockFields
        {...lp}
        kind="video"
        link={s.url}
        title={s.title}
        onLink={(url) => onChange({ ...s, url, image: url === s.url ? s.image : null })}
        onTitle={(title) => onChange({ ...s, title })}
      />
      <LinkPicture
        {...lp}
        image={s.image ?? null}
        kind="video"
        url={s.url}
        onChange={(image, suggested) =>
          onChange({
            ...s,
            image,
            title:
              suggested && !s.title?.[lp.defaultLocale]
                ? {
                    ...s.title,
                    [lp.defaultLocale]: suggested.slice(0, SITE_BLOCK_LIMITS.blockTitle),
                  }
                : s.title,
          })
        }
      />
    </div>
  );
}

/**
 * The picture of a video or post (canvas EditorEmbedBlocks: "shown as a picture … its picture
 * copied"): the server fetches it once from the service into the site's own pictures (stored in
 * the UAE, never hotlinked), under the photo rule. Only a picture that shows no people can be
 * copied here (the editor confirms it, recorded with their name); with people in it the site draws
 * the brand illustration with the play mark instead. Its description is per language.
 */
function LinkPicture({
  kind,
  url,
  image,
  onChange,
  ...lp
}: LangProps & {
  kind: "video" | "social";
  url: string;
  image: SiteImage | null;
  onChange: (image: SiteImage | null, suggestedTitle?: string | null) => void;
}) {
  const t = useT();
  const tn = useTn();
  const copy = useCopySiteLinkPicture();
  const [confirmed, setConfirmed] = useState(false);
  const ready = !!url.trim() && !embedLinkProblem(kind, url) && url.trim().startsWith("https://");
  if (image)
    return (
      <div className="grid gap-3">
        <span className="type-small leading-snug font-semibold!">
          {t("console.website.blocks.picture.title")}
        </span>
        <div className="flex items-start gap-3">
          <StoredThumb className="w-28" imageKey={image.key} />
          <span className="type-caption min-w-0 flex-1 text-muted">
            {t("console.website.blocks.picture.copied")}
          </span>
          <Button size="sm" variant="ghost" onPress={() => onChange(null)}>
            {t("console.website.blocks.picture.remove")}
          </Button>
        </div>
        <LangText
          {...lp}
          isRequired
          help={t("console.website.picture.altHelp")}
          label={t("console.website.picture.alt")}
          maxLength={SITE_V2_LIMITS.imageAlt}
          value={image.alt}
          onChange={(alt) => onChange({ ...image, alt })}
        />
      </div>
    );
  return (
    <div className="grid gap-2">
      <span className="type-small leading-snug font-semibold!">
        {t("console.website.blocks.picture.title")}
      </span>
      <p className="type-caption text-muted">
        {kind === "video"
          ? t("console.website.blocks.picture.helpVideo")
          : t("console.website.blocks.picture.helpSocial")}
      </p>
      <Checkbox isDisabled={!ready} isSelected={confirmed} onChange={setConfirmed}>
        <Checkbox.Content className="flex items-start gap-2">
          <Checkbox.Control className="mt-0.5">
            <Checkbox.Indicator />
          </Checkbox.Control>
          <Label className="type-small">{tn("console.website.picture.confirmNone")}</Label>
        </Checkbox.Content>
      </Checkbox>
      <Button
        className="justify-self-start"
        isDisabled={!ready || !confirmed}
        isPending={copy.isPending}
        size="sm"
        variant="secondary"
        onPress={() =>
          copy.mutate(
            { kind, url: url.trim(), people: "none", athletes: [] },
            {
              onSuccess: (r) =>
                onChange({ key: r.image.key, alt: {}, people: "none", athletes: [] }, r.title),
              onError: (e) => notify.apiError(e),
            },
          )
        }
      >
        {t("console.website.blocks.picture.copy")}
      </Button>
    </div>
  );
}

export function SocialFields({
  section: s,
  onChange,
  locales: _l,
  ...lp
}: Props<SiteSocialSection>) {
  const t = useT();
  const service = s.url ? socialService(s.url) : null;
  // A profile address (one path segment, no post) is told apart from a post's link.
  const profile = (() => {
    if (!service || !s.url) return false;
    try {
      const parts = new URL(s.url.trim()).pathname.split("/").filter(Boolean);
      return parts.length <= 1 && !/^(p|reel|status|video|posts|watch)$/i.test(parts[0] ?? "");
    } catch {
      return false;
    }
  })();
  return (
    <div className="grid gap-5">
      <EmbedBlockFields
        {...lp}
        kind="social"
        link={s.url}
        title={s.title}
        onLink={(url) => onChange({ ...s, url, image: url === s.url ? s.image : null })}
        onTitle={(title) => onChange({ ...s, title })}
      />
      {service && !profile ? (
        <p className="type-caption flex items-center gap-1.5 text-muted" role="status">
          <CircleCheck aria-hidden className="size-3.5 shrink-0" />
          {t("console.website.blocks.social.recognised", {
            service: t.dynamic(`console.website.blocks.social.service.${service}`, service),
          })}
        </p>
      ) : null}
      {profile ? <FieldProblem>{t("console.website.blocks.social.profile")}</FieldProblem> : null}
      <LinkPicture
        {...lp}
        image={s.image ?? null}
        kind="social"
        url={s.url}
        onChange={(image) => onChange({ ...s, image })}
      />
      <LangText
        {...lp}
        multiline
        help={t("console.website.blocks.captionHelp")}
        label={t("console.website.blocks.caption")}
        maxLength={SITE_BLOCK_LIMITS.caption}
        value={s.caption}
        onChange={(caption) => onChange({ ...s, caption })}
      />
      <LatestPostsComing />
    </div>
  );
}

/** "Latest posts: Not yet available", with each network's connection as Coming (board). */
function LatestPostsComing() {
  const t = useT();
  return (
    <section
      aria-labelledby="social-latest"
      className="grid gap-3 rounded-surface border border-separator bg-surface p-3"
    >
      <span className="flex items-start justify-between gap-2">
        <span className="grid gap-1">
          <b className="type-small" id="social-latest">
            {t("console.website.blocks.social.latest")}
          </b>
          <span className="type-caption text-muted">
            {t("console.website.blocks.social.latestHelp")}
          </span>
        </span>
        <StatusChip icon={Clock} label={t("console.website.blocks.social.coming")} tone="default" />
      </span>
      <ul className="grid gap-2">
        {(["instagram", "facebook", "tiktok"] as const).map((n) => (
          <li key={n} className="flex items-center justify-between gap-2">
            <span className="grid gap-1">
              <b className="type-small">
                {t.dynamic(`console.website.blocks.social.service.${n}`, n)}
              </b>
              <span className="type-caption text-muted">
                {t.dynamic(`console.website.blocks.social.connect.${n}`, n)}
              </span>
            </span>
            <StatusChip
              icon={Clock}
              label={t("console.website.blocks.social.coming")}
              tone="default"
            />
          </li>
        ))}
      </ul>
      <p className="type-caption text-muted">{t("console.website.blocks.social.eachStep")}</p>
    </section>
  );
}

export function MapFields({ section: s, onChange, locales: _l, ...lp }: Props<SiteMapSection>) {
  const t = useT();
  return (
    <div className="grid gap-5">
      <EmbedBlockFields
        {...lp}
        kind="map"
        link={s.url}
        title={s.title}
        onLink={(url) => onChange({ ...s, url })}
        onTitle={(title) => onChange({ ...s, title })}
      />
      <LangText
        {...lp}
        help={t("console.website.blocks.placeHelp")}
        label={t("console.website.blocks.place")}
        maxLength={SITE_LIMITS.title}
        value={s.place}
        onChange={(place) => onChange({ ...s, place })}
      />
      <LangText
        {...lp}
        multiline
        label={t("console.website.blocks.line")}
        maxLength={SITE_LIMITS.title * 2}
        value={s.body}
        onChange={(body) => onChange({ ...s, body })}
      />
      <LangText
        {...lp}
        help={t("console.website.blocks.buttonHelp")}
        label={t("console.website.blocks.button")}
        maxLength={SITE_LIMITS.label}
        value={s.label}
        onChange={(label) => onChange({ ...s, label })}
      />
    </div>
  );
}
