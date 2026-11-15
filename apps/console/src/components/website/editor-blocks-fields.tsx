import { useCopySiteLinkPicture } from "@academorix/api/react";
import {
  embedLinkProblem,
  SITE_BLOCK_LIMITS,
  SITE_FORM_KINDS,
  SITE_LIMITS,
  SITE_PARTNER_GROUPS,
  SITE_V2_LIMITS,
  type SiteImage,
  type SiteAppSection,
  type SiteFormKind,
  type SiteFormSection,
  type SiteLocale,
  type SiteMapSection,
  type SiteOpenDaySection,
  type SitePartnerGroup,
  type SitePartnerItem,
  type SitePartnersSection,
  type SiteSocialSection,
  type SiteVideoSection,
} from "@academorix/domain";
import { Gear } from "@gravity-ui/icons";
import { Button, Checkbox, DateField, Description, Label } from "@heroui/react";
import { parseDate, type CalendarDate } from "@internationalized/date";
import { createContext, useContext, useState } from "react";

import { notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { EmbedBlockFields } from "./editor-extras-embed";
import { ItemList, LangText, OptionalLink, PlainText, Segmented, type LangProps } from "./fields";
import { ImageField, StoredThumb } from "./panel-pictures";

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

/** Opens the booking form's settings drawer (the editor provides it). */
export const OpenFormsSettings = createContext<(() => void) | null>(null);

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
  const copy = useCopySiteLinkPicture();
  const [confirmed, setConfirmed] = useState(false);
  const ready = !!url.trim() && !embedLinkProblem(kind, url) && url.trim().startsWith("https://");
  if (image)
    return (
      <div className="grid gap-3">
        <span className="type-small font-medium">{t("console.website.blocks.picture.title")}</span>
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
      <span className="type-small font-medium">{t("console.website.blocks.picture.title")}</span>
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
          <Label className="type-small">{t("console.website.picture.confirmNone")}</Label>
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
    </div>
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

/** A stored day as the field's value; an empty or half-typed one is no value. */
function parseDay(value: string): CalendarDate | null {
  try {
    return value ? parseDate(value) : null;
  } catch {
    return null;
  }
}

export function OpenDayFields({
  section: s,
  onChange,
  locales: _l,
  ...lp
}: Props<SiteOpenDaySection>) {
  const t = useT();
  return (
    <div className="grid gap-5">
      <DateField
        isRequired
        granularity="day"
        value={parseDay(s.date)}
        onChange={(d) => onChange({ ...s, date: d ? d.toString() : "" })}
      >
        <Label>{t("console.website.blocks.openDay.date")}</Label>
        <DateField.Group fullWidth>
          <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
        </DateField.Group>
        <Description>{t("console.website.blocks.openDay.dateHelp")}</Description>
      </DateField>
      <LangText
        {...lp}
        isRequired
        label={t("console.settings.website.title")}
        maxLength={SITE_LIMITS.title}
        value={s.title}
        onChange={(title) => onChange({ ...s, title })}
      />
      <LangText
        {...lp}
        multiline
        help={t("console.website.blocks.openDay.lineHelp")}
        label={t("console.website.blocks.line")}
        maxLength={SITE_LIMITS.title * 2}
        value={s.body}
        onChange={(body) => onChange({ ...s, body })}
      />
      <OptionalLink
        {...lp}
        link={s.cta}
        title={t("console.website.field.mainButton")}
        onChange={(cta) => onChange({ ...s, cta })}
      />
      <OptionalLink
        {...lp}
        link={s.secondary}
        title={t("console.website.field.secondButton")}
        onChange={(secondary) => onChange({ ...s, secondary })}
      />
    </div>
  );
}

export function PartnersFields({
  section: s,
  onChange,
  locales,
  ...lp
}: Props<SitePartnersSection>) {
  const t = useT();
  return (
    <div className="grid gap-5">
      <LangText
        {...lp}
        label={t("console.settings.website.titleOptional")}
        maxLength={SITE_LIMITS.title}
        value={s.title}
        onChange={(title) => onChange({ ...s, title })}
      />
      <LangText
        {...lp}
        multiline
        label={t("console.website.field.intro")}
        maxLength={SITE_LIMITS.title * 2}
        value={s.intro}
        onChange={(intro) => onChange({ ...s, intro })}
      />
      <ItemList<SitePartnerItem>
        addLabel={t("console.website.blocks.partners.add")}
        items={s.items}
        max={SITE_BLOCK_LIMITS.partnerItems}
        name={(it, i) =>
          it.name[lp.lang] ||
          it.name[lp.defaultLocale] ||
          t("console.website.blocks.partners.numbered", { n: i + 1 })
        }
        newItem={() => ({ name: {}, logo: null, href: null, group: "partner" })}
        onChange={(items) => onChange({ ...s, items })}
      >
        {(it, set) => (
          <>
            <LangText
              {...lp}
              isRequired
              help={t("console.website.blocks.partners.nameHelp")}
              label={t("console.website.blocks.partners.name")}
              maxLength={SITE_BLOCK_LIMITS.partnerName}
              value={it.name}
              onChange={(name) => set({ ...it, name })}
            />
            <ImageField
              {...lp}
              crumb={t("console.website.kind.partners")}
              help={t("console.website.blocks.partners.logoHelp")}
              image={it.logo}
              label={t("console.website.blocks.partners.logo")}
              locales={locales}
              onChange={(logo) => set({ ...it, logo })}
            />
            <PlainText
              help={t("console.website.blocks.partners.hrefHelp")}
              inputMode="url"
              label={t("console.website.blocks.partners.href")}
              maxLength={SITE_LIMITS.url}
              value={it.href ?? ""}
              onChange={(v) => set({ ...it, href: v.trim() || null })}
            />
            <Segmented<SitePartnerGroup>
              fallback="partner"
              label={t("console.website.blocks.partners.group")}
              options={SITE_PARTNER_GROUPS.map((id) => ({
                id,
                label: t.dynamic(`console.website.blocks.partners.groups.${id}`, id),
              }))}
              value={it.group}
              onChange={(group) => set({ ...it, group })}
            />
          </>
        )}
      </ItemList>
    </div>
  );
}

export function FormFields({ section: s, onChange, locales: _l, ...lp }: Props<SiteFormSection>) {
  const t = useT();
  const openSettings = useContext(OpenFormsSettings);
  return (
    <div className="grid gap-5">
      <Segmented<SiteFormKind>
        fallback="trial"
        label={t("console.website.blocks.form.which")}
        options={SITE_FORM_KINDS.map((id) => ({
          id,
          label: t.dynamic(`console.website.blocks.form.kinds.${id}`, id),
        }))}
        value={s.variant}
        onChange={(variant) => onChange({ ...s, variant })}
      />
      <p className="type-caption -mt-3 text-muted">
        {t.dynamic(`console.website.blocks.form.help.${s.variant}`, "")}
      </p>
      <LangText
        {...lp}
        label={t("console.settings.website.titleOptional")}
        maxLength={SITE_LIMITS.title}
        value={s.title}
        onChange={(title) => onChange({ ...s, title })}
      />
      <LangText
        {...lp}
        multiline
        label={t("console.website.field.intro")}
        maxLength={SITE_LIMITS.title * 2}
        value={s.intro}
        onChange={(intro) => onChange({ ...s, intro })}
      />
      {openSettings && s.variant === "trial" ? (
        <Button className="justify-self-start" size="sm" variant="secondary" onPress={openSettings}>
          <Gear aria-hidden className="size-4" />
          {t("console.website.blocks.form.settings")}
        </Button>
      ) : null}
    </div>
  );
}

export function AppFields({ section: s, onChange, locales: _l, ...lp }: Props<SiteAppSection>) {
  const t = useT();
  return (
    <div className="grid gap-5">
      <LangText
        {...lp}
        label={t("console.settings.website.titleOptional")}
        maxLength={SITE_LIMITS.title}
        value={s.title}
        onChange={(title) => onChange({ ...s, title })}
      />
      <LangText
        {...lp}
        multiline
        label={t("console.website.field.intro")}
        maxLength={SITE_LIMITS.title * 2}
        value={s.intro}
        onChange={(intro) => onChange({ ...s, intro })}
      />
      <p className="type-caption text-muted">{t("console.website.blocks.app.where")}</p>
    </div>
  );
}
