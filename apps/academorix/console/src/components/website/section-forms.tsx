import {
  SITE_EVENT_KINDS,
  SITE_LIMITS,
  SITE_V2_LIMITS,
  type SiteEventItem,
  type SiteEventKind,
  type SiteEventPrice,
  type SiteFaqItem,
  type SiteFeatureItem,
  type SiteHeroBackground,
  type SiteHeroLayout,
  type SiteImageSide,
  type SiteNumberItem,
  type SiteSectionV2,
  type SiteSpacing,
  type SiteTone,
  type SiteWeekStart,
} from "@academorix/domain";
import { DateField, Description, Input, Label, TextField } from "@heroui/react";
import { parseDateTime, type CalendarDateTime } from "@internationalized/date";
import { useState } from "react";

import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { minorToText, textToMinor } from "../dashboard/settings/website-editor-model";
import {
  Choice,
  FieldGroup,
  ItemList,
  LangText,
  LinkFields,
  OptionalLink,
  PictureChoice,
  PlainText,
  Segmented,
  Toggle,
  type LangProps,
} from "./fields";
import { MapFields, SocialFields, VideoFields } from "./editor-blocks-fields";
import { AppFields } from "./editor-appsection";
import { FormFields } from "./editor-form";
import { OpenDayFields } from "./editor-openday";
import { PartnersFields } from "./editor-partners";
import { DownloadFields } from "./editor-downloads";
import { FeesOffers } from "./fees-offers";
import { LiveItems as CoachItems, type PanelLiveSection } from "./live-items";
import { NewsFields } from "./news-section";
import { PictogramPicker, type FeaturePictogram } from "./panel-pictogram";
import { GalleryPictures, ImageField } from "./panel-pictures";
import {
  HeroBackgroundPreview,
  HeroLayoutPreview,
  ImageSidePreview,
  TonePreview,
} from "./panel-previews";
import { QuotesFields } from "./panel-quotes";
import { ResultsFields } from "./results-panel";
import type { EditorLanguage, LiveSection, WebsiteEditorSlots } from "./slot-types";
import { newLink } from "./website-model";

/*
 * The settings of one section (the end panel; canvas EditorMain, EditorLiveSection,
 * EditorImages, QuotePermission, CoachConsent), typed per kind. Every field the public reads is
 * typed per language; nothing here is free HTML, a style or a script. Choices the person can see
 * (a background, a layout, a colour, the side of a picture) are picture choices. The live sections
 * (programmes, schedule, trials, fees, branches, coaches) show their own words here and hand their
 * chosen records to the `LiveItems` slot. Pictures (hero photo, text picture, gallery) go through
 * the picture drawer, with who is in each one declared and every child tagged.
 *
 * Long texts are plain text areas (the site draws paragraphs from line breaks); a news post's
 * words use the rich text editor (news-rich-text.tsx). The wave 3f kinds (link blocks, open day,
 * partners, forms, app) have their fields in editor-blocks-fields.tsx and editor-downloads.tsx.
 */

export interface SectionFormProps extends EditorLanguage {
  section: SiteSectionV2;
  onChange: (next: SiteSectionV2) => void;
  canShowFees: boolean;
  LiveItems?: WebsiteEditorSlots["LiveItems"];
}

export function SectionForm(props: SectionFormProps) {
  const t = useT();
  const { section: s, onChange } = props;
  return (
    <div className="grid gap-5">
      <KindFields {...props} />
      <FieldGroup title={t("console.website.field.layoutGroup")}>
        <Segmented<SiteSpacing>
          fallback="regular"
          label={t("console.website.field.spacing")}
          options={(["compact", "regular", "roomy"] as const).map((id) => ({
            id,
            label: t.dynamic(`console.website.option.spacing.${id}`, id),
          }))}
          value={s.spacing}
          onChange={(spacing) => onChange({ ...s, spacing })}
        />
        <PlainText
          help={t("console.website.field.anchorHelp")}
          label={t("console.website.field.anchor")}
          maxLength={40}
          value={s.anchor ?? ""}
          onChange={(v) => {
            const anchor = v
              .toLowerCase()
              .replace(/[^a-z0-9-]+/g, "-")
              .replace(/^-+/, "");
            onChange({ ...s, anchor: anchor || null });
          }}
        />
      </FieldGroup>
    </div>
  );
}

const tones = ["plain", "dark", "brand"] as const satisfies readonly SiteTone[];
const backgrounds = [
  "brand",
  "pattern",
  "plain",
  "photo",
] as const satisfies readonly SiteHeroBackground[];
const layouts = ["start", "center", "split"] as const satisfies readonly SiteHeroLayout[];
const sides = ["start", "end"] as const satisfies readonly SiteImageSide[];

/** A highlight with its optional pictogram (the field the domain adds for the site's cards). */
type FeatureWithIcon = SiteFeatureItem & { icon?: string | null };

function KindFields({ section: s, onChange, ...p }: SectionFormProps) {
  const t = useT();
  const lp: LangProps = { lang: p.lang, defaultLocale: p.defaultLocale };
  const crumb = t.dynamic(`console.website.kind.${s.kind}`, s.kind);
  const title = (required: boolean) => (
    <LangText
      {...lp}
      isRequired={required}
      label={
        required ? t("console.settings.website.title") : t("console.settings.website.titleOptional")
      }
      maxLength={SITE_LIMITS.title}
      value={"title" in s ? s.title : undefined}
      onChange={(v) => onChange({ ...s, title: v } as SiteSectionV2)}
    />
  );
  const intro = (value: SiteSectionV2 & { intro?: unknown }) => (
    <LangText
      {...lp}
      multiline
      label={t("console.website.field.intro")}
      maxLength={SITE_LIMITS.title * 2}
      value={"intro" in value ? (value.intro as Record<string, string> | undefined) : undefined}
      onChange={(next) => onChange({ ...s, intro: next } as SiteSectionV2)}
    />
  );
  const toneField = (value: SiteTone | undefined, set: (v: SiteTone) => void) => (
    <PictureChoice<SiteTone>
      fallback="plain"
      label={t("console.website.field.tone")}
      options={tones.map((id) => ({
        id,
        label: t.dynamic(`console.website.option.tone.${id}`, id),
        preview: <TonePreview tone={id} />,
      }))}
      value={value}
      onChange={set}
    />
  );

  switch (s.kind) {
    case "hero":
      return (
        <div className="grid gap-5">
          <LangText
            {...lp}
            help={t("console.website.field.eyebrowHelp")}
            label={t("console.website.field.eyebrow")}
            maxLength={SITE_V2_LIMITS.eyebrow}
            value={s.eyebrow}
            onChange={(eyebrow) => onChange({ ...s, eyebrow })}
          />
          {title(true)}
          <LangText
            {...lp}
            multiline
            label={t("console.settings.website.subtitle")}
            maxLength={SITE_LIMITS.title * 2}
            value={s.subtitle}
            onChange={(subtitle) => onChange({ ...s, subtitle })}
          />
          <PictureChoice<SiteHeroBackground>
            fallback="brand"
            label={t("console.website.field.background")}
            options={backgrounds.map((id) => ({
              id,
              label: t.dynamic(`console.website.option.background.${id}`, id),
              preview: <HeroBackgroundPreview kind={id} />,
            }))}
            value={s.background}
            onChange={(background) => onChange({ ...s, background })}
          />
          {s.background === "photo" ? (
            <>
              <ImageField
                {...lp}
                crumb={crumb}
                help={t("console.website.picture.heroHelp")}
                image={s.image}
                label={t("console.website.field.picture")}
                locales={p.locales}
                onChange={(image) => onChange({ ...s, image })}
              />
              {!s.image ? (
                <Notice kind="warning">{t("console.website.picture.photoNeeded")}</Notice>
              ) : null}
            </>
          ) : null}
          <PictureChoice<SiteHeroLayout>
            fallback="start"
            label={t("console.website.field.heroLayout")}
            options={layouts.map((id) => ({
              id,
              label: t.dynamic(`console.website.option.layout.${id}`, id),
              preview: <HeroLayoutPreview layout={id} />,
            }))}
            value={s.layout}
            onChange={(layout) => onChange({ ...s, layout })}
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
    case "text":
      return (
        <div className="grid gap-5">
          {title(false)}
          <LangText
            {...lp}
            isRequired
            multiline
            help={t("console.settings.website.bodyHelp")}
            label={t("console.settings.website.body")}
            maxLength={SITE_LIMITS.body}
            value={s.body}
            onChange={(body) => onChange({ ...s, body })}
          />
          <ImageField
            {...lp}
            crumb={crumb}
            image={s.image}
            label={t("console.website.field.pictureOptional")}
            locales={p.locales}
            onChange={(image) => onChange({ ...s, image })}
          />
          {s.image ? (
            <PictureChoice<SiteImageSide>
              fallback="start"
              label={t("console.website.field.imageSide")}
              options={sides.map((id) => ({
                id,
                label: t.dynamic(`console.website.option.imageSide.${id}`, id),
                preview: <ImageSidePreview side={id} />,
              }))}
              value={s.imageSide}
              onChange={(imageSide) => onChange({ ...s, imageSide })}
            />
          ) : null}
        </div>
      );
    case "features":
      return (
        <div className="grid gap-5">
          {title(false)}
          {intro(s)}
          {toneField(s.tone, (tone) => onChange({ ...s, tone }))}
          <ItemList<SiteFeatureItem>
            addLabel={t("console.settings.website.addItem")}
            items={s.items}
            max={SITE_LIMITS.featureItems}
            name={(it, i) => it.title[p.lang] || t("console.website.field.itemN", { n: i + 1 })}
            newItem={() => ({ title: {}, body: {} })}
            onChange={(items) => onChange({ ...s, items })}
          >
            {(it, set) => (
              <>
                <PictogramPicker
                  value={(it as FeatureWithIcon).icon}
                  onChange={(icon) => set(withIcon(it, icon))}
                />
                <LangText
                  {...lp}
                  isRequired
                  label={t("console.settings.website.itemTitle")}
                  maxLength={SITE_LIMITS.title}
                  value={it.title}
                  onChange={(v) => set({ ...it, title: v })}
                />
                <LangText
                  {...lp}
                  multiline
                  label={t("console.settings.website.itemBody")}
                  maxLength={SITE_LIMITS.body / 4}
                  value={it.body}
                  onChange={(v) => set({ ...it, body: v })}
                />
              </>
            )}
          </ItemList>
        </div>
      );
    case "numbers":
      return (
        <div className="grid gap-5">
          <p className="type-small text-muted">{t("console.website.field.numbersHelp")}</p>
          <ItemList<SiteNumberItem>
            addLabel={t("console.website.field.addNumber")}
            items={s.items}
            max={SITE_V2_LIMITS.numberItems}
            name={(it, i) => it.label[p.lang] || t("console.website.field.itemN", { n: i + 1 })}
            newItem={() => ({ value: {}, label: {} })}
            onChange={(items) => onChange({ ...s, items })}
          >
            {(it, set) => (
              <>
                <LangText
                  {...lp}
                  isRequired
                  help={t("console.website.field.numberValueHelp")}
                  label={t("console.website.field.numberValue")}
                  maxLength={SITE_V2_LIMITS.numberValue}
                  value={it.value}
                  onChange={(v) => set({ ...it, value: v })}
                />
                <LangText
                  {...lp}
                  isRequired
                  label={t("console.website.field.numberLabel")}
                  maxLength={SITE_LIMITS.label * 2}
                  value={it.label}
                  onChange={(v) => set({ ...it, label: v })}
                />
              </>
            )}
          </ItemList>
        </div>
      );
    case "faq":
      return (
        <div className="grid gap-5">
          {title(false)}
          <ItemList<SiteFaqItem>
            addLabel={t("console.website.field.addQuestion")}
            items={s.items}
            max={SITE_V2_LIMITS.faqItems}
            name={(it, i) =>
              it.question[p.lang] || t("console.website.field.questionN", { n: i + 1 })
            }
            newItem={() => ({ question: {}, answer: {} })}
            onChange={(items) => onChange({ ...s, items })}
          >
            {(it, set) => (
              <>
                <LangText
                  {...lp}
                  isRequired
                  label={t("console.website.field.question")}
                  maxLength={SITE_LIMITS.title * 2}
                  value={it.question}
                  onChange={(v) => set({ ...it, question: v })}
                />
                <LangText
                  {...lp}
                  isRequired
                  multiline
                  label={t("console.website.field.answer")}
                  maxLength={SITE_LIMITS.body / 2}
                  value={it.answer}
                  onChange={(v) => set({ ...it, answer: v })}
                />
              </>
            )}
          </ItemList>
        </div>
      );
    case "cta":
      return (
        <div className="grid gap-5">
          {title(true)}
          <LangText
            {...lp}
            multiline
            label={t("console.website.field.ctaLine")}
            maxLength={SITE_LIMITS.title * 2}
            value={s.body}
            onChange={(body) => onChange({ ...s, body })}
          />
          {toneField(s.tone, (tone) => onChange({ ...s, tone }))}
          <FieldGroup title={t("console.website.field.mainButton")}>
            <LinkFields
              {...lp}
              link={s.link ?? newLink()}
              onChange={(link) => onChange({ ...s, link })}
            />
          </FieldGroup>
          <OptionalLink
            {...lp}
            link={s.secondary}
            title={t("console.website.field.secondButton")}
            onChange={(secondary) => onChange({ ...s, secondary })}
          />
        </div>
      );
    case "contact":
      return (
        <div className="grid gap-5">
          {title(false)}
          <PlainText
            inputMode="email"
            label={t("console.settings.website.email")}
            value={s.email ?? ""}
            onChange={(v) => onChange({ ...s, email: v.trim() || null })}
          />
          <PlainText
            inputMode="tel"
            label={t("console.settings.website.phone")}
            value={s.phone ?? ""}
            onChange={(v) => onChange({ ...s, phone: v.trim() || null })}
          />
          <LangText
            {...lp}
            label={t("console.settings.website.streetAddress")}
            maxLength={SITE_LIMITS.title * 2}
            value={s.address}
            onChange={(address) => onChange({ ...s, address })}
          />
          <LangText
            {...lp}
            label={t("console.settings.website.city")}
            maxLength={SITE_LIMITS.title}
            value={s.city}
            onChange={(city) => onChange({ ...s, city })}
          />
          <LangText
            {...lp}
            label={t("console.settings.website.region")}
            maxLength={SITE_LIMITS.title}
            value={s.region}
            onChange={(region) => onChange({ ...s, region })}
          />
          <PlainText
            label={t("console.settings.website.postalCode")}
            maxLength={12}
            value={s.postalCode ?? ""}
            onChange={(v) => onChange({ ...s, postalCode: v.trim() || null })}
          />
          <PlainText
            help={t("console.settings.website.countryHelp")}
            label={t("console.settings.website.country")}
            maxLength={2}
            value={s.country ?? ""}
            onChange={(v) => onChange({ ...s, country: v.trim().toUpperCase() || null })}
          />
          <ItemList<string>
            addLabel={t("console.settings.website.addSocial")}
            items={s.social ?? []}
            max={SITE_LIMITS.socialLinks}
            name={(_, i) => t("console.settings.website.socialLink", { n: i + 1 })}
            newItem={() => ""}
            onChange={(social) => onChange({ ...s, social })}
          >
            {(url, set, i) => (
              <PlainText
                help={t("console.settings.website.socialHelp")}
                inputMode="url"
                label={t("console.settings.website.socialLink", { n: i + 1 })}
                maxLength={SITE_LIMITS.url}
                value={url}
                onChange={(v) => set(v.trim())}
              />
            )}
          </ItemList>
        </div>
      );
    case "events":
      return (
        <div className="grid gap-5">
          {title(false)}
          <Notice kind="info">{t("console.settings.website.event.help")}</Notice>
          <ItemList<SiteEventItem>
            addLabel={t("console.settings.website.addEvent")}
            items={s.items}
            max={SITE_LIMITS.eventItems}
            name={(e, i) =>
              e.title[p.lang] || t("console.settings.website.event.untitled", { n: i + 1 })
            }
            newItem={() => ({
              type: "session",
              title: {},
              startsAt: "",
              endsAt: "",
              venue: {},
              address: {},
            })}
            onChange={(items) => onChange({ ...s, items })}
          >
            {(e, set) => (
              <EventFields {...lp} currency={eventCurrency(s.items)} event={e} onChange={set} />
            )}
          </ItemList>
        </div>
      );
    case "gallery":
      return (
        <div className="grid gap-5">
          {title(false)}
          {intro(s)}
          <GalleryPictures
            {...lp}
            crumb={crumb}
            items={s.items}
            locales={p.locales}
            onChange={(items) => onChange({ ...s, items })}
          />
        </div>
      );
    case "quotes":
      return (
        <div className="grid gap-5">
          {title(false)}
          <QuotesFields {...lp} section={s} onChange={onChange} />
        </div>
      );
    case "news":
      return (
        <div className="grid gap-5">
          {title(false)}
          {intro(s)}
          <NewsFields {...lp} locales={p.locales} section={s} onChange={onChange} />
        </div>
      );
    case "results":
      return (
        <ResultsFields
          {...lp}
          locales={p.locales}
          section={s}
          onChange={(next) => onChange(next)}
        />
      );
    case "programmes":
    case "schedule":
    case "trials":
    case "fees":
    case "branches":
    case "coaches":
      return <LiveFields {...p} section={s} onChange={onChange} />;
    case "video":
      return <VideoFields {...lp} locales={p.locales} section={s} onChange={onChange} />;
    case "social":
      return <SocialFields {...lp} locales={p.locales} section={s} onChange={onChange} />;
    case "map":
      return <MapFields {...lp} locales={p.locales} section={s} onChange={onChange} />;
    case "download":
      return <DownloadFields {...lp} section={s} onChange={onChange} />;
    case "openday":
      return <OpenDayFields {...lp} locales={p.locales} section={s} onChange={onChange} />;
    case "partners":
      return <PartnersFields {...lp} locales={p.locales} section={s} onChange={onChange} />;
    case "form":
      return <FormFields {...lp} locales={p.locales} section={s} onChange={onChange} />;
    case "app":
      return <AppFields {...lp} locales={p.locales} section={s} onChange={onChange} />;
  }
}

/** A highlight with its pictogram set, or without one (the key removed, never left empty). */
function withIcon(it: SiteFeatureItem, icon: FeaturePictogram | null): SiteFeatureItem {
  const { icon: _old, ...rest } = it as FeatureWithIcon;
  const next: FeatureWithIcon = icon ? { ...rest, icon } : rest;
  return next as SiteFeatureItem;
}

/**
 * The academy's own words around a live section (canvas EditorLiveSection: title, the chosen
 * records, "Show each programme's fee", the "Register" button), with its chosen records in the
 * slot. Coaches pick from the staff list in the same way.
 */
function LiveFields({
  section: s,
  onChange,
  LiveItems,
  canShowFees,
  ...lang
}: Omit<SectionFormProps, "section"> & { section: PanelLiveSection }) {
  const t = useT();
  const lp: LangProps = { lang: lang.lang, defaultLocale: lang.defaultLocale };
  const set = (patch: Partial<PanelLiveSection>) => onChange({ ...s, ...patch } as SiteSectionV2);
  const picker =
    s.kind === "coaches" ? (
      <CoachItems {...lang} canShowFees={canShowFees} section={s} onChange={onChange} />
    ) : LiveItems ? (
      <LiveItems
        {...lang}
        canShowFees={canShowFees}
        section={s}
        onChange={(next: LiveSection) => onChange(next)}
      />
    ) : (
      <p className="type-small text-muted">{t("console.website.live.pickerSoon")}</p>
    );
  return (
    <div className="grid gap-5">
      <LangText
        {...lp}
        label={t("console.settings.website.titleOptional")}
        maxLength={SITE_LIMITS.title}
        value={s.title}
        onChange={(title) => set({ title })}
      />
      {s.kind === "programmes" || s.kind === "coaches" ? (
        <LangText
          {...lp}
          multiline
          label={t("console.website.field.intro")}
          maxLength={SITE_LIMITS.title * 2}
          value={s.intro}
          onChange={(intro) => set({ intro })}
        />
      ) : null}
      {picker}
      {s.kind === "programmes" ? (
        <>
          <Toggle
            help={canShowFees ? undefined : t("console.website.live.feesNeedPermission")}
            isDisabled={!canShowFees && !s.showFee}
            isSelected={!!s.showFee}
            label={t("console.website.live.showFee")}
            onChange={(showFee) => set({ showFee })}
          />
          <OptionalLink
            {...lp}
            link={s.register}
            title={t("console.website.live.registerButton")}
            onChange={(register) => set({ register })}
          />
        </>
      ) : null}
      {s.kind === "schedule" ? (
        <Segmented<SiteWeekStart>
          fallback="mon"
          label={t("console.website.field.weekStart")}
          options={(["sat", "sun", "mon"] as const).map((id) => ({
            id,
            label: t.dynamic(`console.website.option.weekStart.${id}`, id),
          }))}
          value={s.weekStart}
          onChange={(weekStart) => set({ weekStart })}
        />
      ) : null}
      {s.kind === "trials" ? (
        <OptionalLink
          {...lp}
          link={s.booking}
          title={t("console.website.live.bookingButton")}
          onChange={(booking) => set({ booking })}
        />
      ) : null}
      {s.kind === "fees" ? (
        <>
          <LangText
            {...lp}
            help={t("console.website.live.feesNoteHelp")}
            label={t("console.website.live.feesNote")}
            maxLength={SITE_LIMITS.title * 2}
            value={s.note}
            onChange={(note) => set({ note })}
          />
          {/* The offers under the plans (canvas EditorSectionFees): chosen by finance staff. */}
          <FeesOffers {...lp} section={s} onChange={(next) => onChange(next as SiteSectionV2)} />
          {/* The academy's own words under the offers' title; anyone who edits the page may edit them. */}
          <LangText
            {...lp}
            multiline
            help={t("console.website.live.offersNoteHelp")}
            label={t("console.website.live.offersNote")}
            maxLength={SITE_V2_LIMITS.offersNote}
            placeholder={t("console.website.live.offersNoteExample")}
            value={s.offersNote}
            onChange={(offersNote) => set({ offersNote })}
          />
        </>
      ) : null}
    </div>
  );
}

/** The currency a newly priced event starts in: the one another event already uses. */
const eventCurrency = (items: readonly SiteEventItem[]) =>
  items.find((e) => e.price?.currency)?.price?.currency ?? "";

/** One typed public event (v1's events section, unchanged): the academy's words, never a person. */
function EventFields({
  event: e,
  currency,
  onChange,
  ...lp
}: LangProps & {
  event: SiteEventItem;
  currency: string;
  onChange: (e: SiteEventItem) => void;
}) {
  const t = useT();
  return (
    <>
      <Choice<SiteEventKind>
        fallback="session"
        label={t("console.settings.website.event.type")}
        options={SITE_EVENT_KINDS.map((id) => ({
          id,
          label: t.dynamic(`console.settings.website.event.kind.${id}`, id),
        }))}
        value={e.type}
        onChange={(type) => onChange({ ...e, type })}
      />
      <LangText
        {...lp}
        isRequired
        label={t("console.settings.website.event.title")}
        maxLength={SITE_LIMITS.title}
        value={e.title}
        onChange={(title) => onChange({ ...e, title })}
      />
      <LangText
        {...lp}
        multiline
        label={t("console.settings.website.event.description")}
        maxLength={SITE_LIMITS.body / 4}
        value={e.description}
        onChange={(description) => onChange({ ...e, description })}
      />
      <WallTime
        help={t("console.settings.website.event.timeHelp")}
        label={t("console.settings.website.event.startsAt")}
        value={e.startsAt}
        onChange={(startsAt) => onChange({ ...e, startsAt })}
      />
      <WallTime
        label={t("console.settings.website.event.endsAt")}
        value={e.endsAt}
        onChange={(endsAt) => onChange({ ...e, endsAt })}
      />
      <LangText
        {...lp}
        isRequired
        label={t("console.settings.website.event.venue")}
        maxLength={SITE_LIMITS.title}
        value={e.venue}
        onChange={(venue) => onChange({ ...e, venue })}
      />
      <LangText
        {...lp}
        isRequired
        label={t("console.settings.website.streetAddress")}
        maxLength={SITE_LIMITS.title * 2}
        value={e.address}
        onChange={(address) => onChange({ ...e, address })}
      />
      <LangText
        {...lp}
        label={t("console.settings.website.city")}
        maxLength={SITE_LIMITS.title}
        value={e.city}
        onChange={(city) => onChange({ ...e, city })}
      />
      <PlainText
        help={t("console.settings.website.countryHelp")}
        label={t("console.settings.website.country")}
        maxLength={2}
        value={e.country ?? ""}
        onChange={(v) => onChange({ ...e, country: v.trim().toUpperCase() || null })}
      />
      <Toggle
        isSelected={!!e.price}
        label={t("console.settings.website.event.priced")}
        onChange={(on) => onChange({ ...e, price: on ? { amountMinor: 0, currency } : null })}
      />
      {e.price ? (
        <PriceFields price={e.price} onChange={(price) => onChange({ ...e, price })} />
      ) : null}
      <PlainText
        help={t("console.settings.website.event.bookingHelp")}
        inputMode="url"
        label={t("console.settings.website.event.bookingUrl")}
        maxLength={SITE_LIMITS.url}
        value={e.bookingUrl ?? ""}
        onChange={(v) => onChange({ ...e, bookingUrl: v.trim() || null })}
      />
      <Toggle
        isSelected={!!e.cancelled}
        label={t("console.settings.website.event.cancelled")}
        onChange={(cancelled) => onChange({ ...e, cancelled })}
      />
    </>
  );
}

/** A venue wall-clock time `YYYY-MM-DDTHH:mm` (no zone: the site states the academy's). */
function WallTime({
  label,
  value,
  onChange,
  help,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  help?: string;
}) {
  return (
    <DateField
      granularity="minute"
      hourCycle={24}
      value={parseWall(value)}
      onChange={(d) => onChange(d ? d.toString().slice(0, 16) : "")}
    >
      <Label>{label}</Label>
      <DateField.Group fullWidth>
        <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
      </DateField.Group>
      {help ? <Description>{help}</Description> : null}
    </DateField>
  );
}

/** A stored wall time as the field's value; a half-typed or empty one is no value. */
function parseWall(value: string): CalendarDateTime | null {
  try {
    return value ? parseDateTime(value) : null;
  } catch {
    return null;
  }
}

/** A price typed as an amount and kept as integer minor units (never a float). */
function PriceFields({
  price,
  onChange,
}: {
  price: SiteEventPrice;
  onChange: (p: SiteEventPrice) => void;
}) {
  const t = useT();
  const [text, setText] = useState(() => minorToText(price.amountMinor, price.currency));
  // What was typed stays while it still means the stored amount ("12." while typing "12.5").
  const shown =
    (textToMinor(text, price.currency) ?? 0) === price.amountMinor
      ? text
      : minorToText(price.amountMinor, price.currency);
  return (
    <>
      <TextField
        value={shown}
        onChange={(v) => {
          const amountMinor = textToMinor(v, price.currency);
          if (amountMinor === null && v.trim() !== "") return;
          setText(v);
          onChange({ ...price, amountMinor: amountMinor ?? 0 });
        }}
      >
        <Label>{t("console.settings.website.event.price")}</Label>
        <Input className="tabular-nums" dir="ltr" inputMode="decimal" />
        <Description>{t("console.settings.website.event.priceHelp")}</Description>
      </TextField>
      <PlainText
        help={t("console.settings.website.event.currencyHelp")}
        label={t("console.settings.website.event.currency")}
        maxLength={3}
        value={price.currency}
        onChange={(v) =>
          onChange({
            ...price,
            currency: v
              .replace(/[^a-z]/gi, "")
              .slice(0, 3)
              .toUpperCase(),
          })
        }
      />
    </>
  );
}
