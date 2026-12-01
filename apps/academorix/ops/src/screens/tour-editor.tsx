import { ILLUSTRATION_NAMES, type BrandIllustrationName } from "@academorix/brand/illustrations";
import {
  useOperatorPlatformGuides,
  useResetPlatformGuide,
  useSavePlatformGuide,
} from "@academorix/api/react";
import {
  GUIDE_MANIFEST,
  validatePlatformTour,
  type PlatformTour,
  type PlatformTourRecord,
  type PlatformTourSlide,
} from "@academorix/domain";
import { ArrowDown, ArrowUp, TrashBin, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Description, Input, Label, Link, TextArea, TextField, toast } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { Picker } from "@/components/picker/picker";
import { SpotIllustration } from "@/components/spot-illustration/spot-illustration";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import {
  addSlide,
  audienceOptions,
  bumpVersion,
  canAddSlide,
  forSave,
  isDirty,
  moveSlide,
  patchSlide,
  pictureLabel,
  previewWords,
  removeSlide,
  russianMayBeStale,
  setCtaLabel,
  setWords,
  TOUR_LOCALES,
  toTour,
  tourTitle,
  type TourLocale,
} from "@/functions/tours.function";
import {
  Choice,
  Empty,
  Facts,
  LoadError,
  Loading,
  MultiChoice,
  PageHeader,
  ReasonDialog,
  Section,
} from "@/components/ui";

/*
 * The tour editor (Ops > Tours > one tour): the tour's switch, order, audience and version, then
 * its slides — one picture each (a brand illustration: shapes, never words), the scene and the
 * control the player rings, and the words in English and Arabic (Russian optional: left empty, the
 * apps show their own translation, or English once the English words change) — with a preview of the slide being
 * edited beside it. Saving asks for a reason (and a fresh second factor); "Back to the built-in
 * tour" deletes the saved copy, so the apps show their code again. Read-only without `platform_config`.
 */

const PICTURES: ReadonlySet<string> = new Set(ILLUSTRATION_NAMES);
const NONE = "";

const anchorsFor = (app: PlatformTour["app"]): string[] =>
  Object.entries(GUIDE_MANIFEST)
    .filter(([, e]) => e.apps.includes(app))
    .map(([id]) => id)
    .sort();

export function TourEditorScreen() {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorPlatformGuides();
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const record = q.data.tours.find((x) => x.id === id);
  if (!record)
    return (
      <div className="space-y-4">
        <Empty>{t("ops.tours.notFound")}</Empty>
        <Link className="text-link hover:underline" href="/tours">
          {t("ops.tours.back")}
        </Link>
      </div>
    );
  // Keyed by what is saved: after a save or a reset the editor starts from the new state.
  return (
    <TourEditor
      key={`${record.id}:${record.updatedAt ?? "built-in"}`}
      canEdit={q.data.canEdit}
      record={record}
      tours={q.data.tours}
    />
  );
}

function TourEditor({
  record,
  tours,
  canEdit,
}: {
  record: PlatformTourRecord;
  tours: readonly PlatformTourRecord[];
  canEdit: boolean;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const save = useSavePlatformGuide();
  const reset = useResetPlatformGuide();
  const loaded = useMemo(() => toTour(record), [record]);
  const [draft, setDraft] = useState<PlatformTour>(loaded);
  const [at, setAt] = useState(0);
  const [lang, setLang] = useState<TourLocale>("en");
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  const anchors = useMemo(() => anchorsFor(draft.app), [draft.app]);
  // Checked and saved without empty Russian words (an untouched Russian field is not a problem).
  const prepared = useMemo(() => forSave(draft), [draft]);
  const problem = validatePlatformTour(prepared, { pictures: PICTURES, anchors: new Set(anchors) });
  const dirty = isDirty(loaded, prepared);
  const readOnly = !canEdit;
  const roles = audienceOptions(tours, draft.app, draft.audience);
  const slide = draft.slides[Math.min(at, draft.slides.length - 1)]!;

  const pictureOptions = [
    { id: NONE, label: t("ops.tours.noPicture") },
    ...ILLUSTRATION_NAMES.map((n) => ({ id: n, label: pictureLabel(n) })),
  ];
  const spotlightOptions = [
    { id: NONE, label: t("ops.tours.noSpotlight") },
    ...anchors.map((a) => ({ id: a, label: a })),
  ];

  const edit = (next: PlatformTour) => setDraft(next);
  const onSave = (reason: string) =>
    save.mutate(
      { id: draft.id, tour: prepared, reason },
      {
        onSuccess: () => {
          setSaving(false);
          toast.success(t("ops.tours.savedDone"));
        },
      },
    );
  const onReset = (reason: string) =>
    reset.mutate(
      { id: draft.id, reason },
      {
        onSuccess: (r) => {
          setResetting(false);
          toast.success(t("ops.tours.resetDone"));
          // A tour that is not in the code is gone: back to the list.
          if (!r.tour) void navigate("/tours");
        },
      },
    );

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          readOnly ? null : (
            <>
              {record.stored ? (
                <Button variant="tertiary" onPress={() => setResetting(true)}>
                  {t("ops.tours.reset")}
                </Button>
              ) : null}
              <Button
                isDisabled={!dirty}
                variant="tertiary"
                onPress={() => {
                  setDraft(loaded);
                  setAt(0);
                }}
              >
                {t("ops.tours.discard")}
              </Button>
              <Button
                isDisabled={!dirty || problem !== null}
                variant="primary"
                onPress={() => setSaving(true)}
              >
                {t("ops.tours.save")}
              </Button>
            </>
          )
        }
        badge={
          <ToneChip
            label={record.stored ? t("ops.tours.saved") : t("ops.tours.builtIn")}
            tone={record.stored ? "accent" : "default"}
          />
        }
        description={
          <span dir="ltr">
            {draft.id} · {t(`ops.tours.app.${draft.app}`)} · {t(`ops.tours.kind.${draft.kind}`)}
          </span>
        }
        title={tourTitle(draft)}
      />
      <Link className="inline-block text-sm text-link hover:underline" href="/tours">
        {t("ops.tours.back")}
      </Link>
      {readOnly ? <p className="text-sm text-muted">{t("ops.tours.readOnly")}</p> : null}
      {problem && !readOnly ? (
        <p className="text-sm text-danger" dir="auto" role="alert">
          {problem}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0 space-y-6">
          <Section title={t("ops.tours.settings")}>
            <Choice
              label={t("ops.tours.col.state")}
              options={[
                { id: "on", label: t("ops.tours.on") },
                { id: "off", label: t("ops.tours.off") },
              ]}
              value={draft.enabled ? "on" : "off"}
              onChange={(v) => !readOnly && edit({ ...draft, enabled: v === "on" })}
            />
            <p className="text-xs text-muted">
              {draft.enabled ? t("ops.tours.onHint") : t("ops.tours.offHint")}
            </p>
            <MultiChoice
              label={t("ops.tours.col.audience")}
              options={roles.map((r) => ({ id: r, label: r }))}
              value={draft.audience}
              onChange={(audience) => !readOnly && edit({ ...draft, audience })}
            />
            <p className="text-xs text-muted">{t("ops.tours.audienceHint")}</p>
            <div className="flex flex-wrap items-end gap-4">
              <TextField
                className="w-32"
                isDisabled={readOnly}
                name="order"
                type="number"
                value={String(draft.order)}
                onChange={(v) => edit({ ...draft, order: Math.max(0, Math.trunc(Number(v) || 0)) })}
              >
                <Label>{t("ops.tours.order")}</Label>
                <Input dir="ltr" min={0} />
                <Description>{t("ops.tours.orderHint")}</Description>
              </TextField>
              <div className="space-y-1">
                <p className="text-sm font-medium">{t("ops.tours.version")}</p>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums">{draft.version}</span>
                  {readOnly ? null : (
                    <Button size="sm" variant="secondary" onPress={() => edit(bumpVersion(draft))}>
                      {t("ops.tours.showAgain")}
                    </Button>
                  )}
                </div>
                <p className="max-w-xs text-xs text-muted">{t("ops.tours.versionHint")}</p>
              </div>
            </div>
            <Facts
              items={[
                ...(draft.surface ? [{ label: t("ops.tours.surface"), value: draft.surface }] : []),
                ...(draft.module ? [{ label: t("ops.tours.module"), value: draft.module }] : []),
                ...(draft.release
                  ? [
                      {
                        label: t("ops.tours.release"),
                        value: `${draft.release.version} · ${draft.release.date}`,
                      },
                    ]
                  : []),
              ]}
            />
          </Section>

          <Section
            actions={
              readOnly || !canAddSlide(draft) ? null : (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    const next = addSlide(draft);
                    edit(next);
                    setAt(next.slides.length - 1);
                  }}
                >
                  {t("ops.tours.addSlide")}
                </Button>
              )
            }
            title={t("ops.tours.slides", { n: draft.slides.length })}
          >
            <ol className="space-y-4">
              {draft.slides.map((s, i) => (
                <li
                  key={s.key}
                  className={`space-y-3 rounded-lg border p-3 ${i === at ? "border-accent" : "border-separator"}`}
                  onFocusCapture={() => setAt(i)}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-heading text-base font-bold uppercase">
                      {t("ops.tours.slide", { n: i + 1 })}
                    </h3>
                    {readOnly ? null : (
                      <div className="flex gap-1">
                        <Button
                          aria-label={t("ops.tours.moveUp", { n: i + 1 })}
                          isDisabled={i === 0}
                          isIconOnly
                          size="sm"
                          variant="tertiary"
                          onPress={() => {
                            edit(moveSlide(draft, s.key, -1));
                            setAt(Math.max(0, i - 1));
                          }}
                        >
                          <ArrowUp aria-hidden className="size-4" />
                        </Button>
                        <Button
                          aria-label={t("ops.tours.moveDown", { n: i + 1 })}
                          isDisabled={i === draft.slides.length - 1}
                          isIconOnly
                          size="sm"
                          variant="tertiary"
                          onPress={() => {
                            edit(moveSlide(draft, s.key, 1));
                            setAt(Math.min(draft.slides.length - 1, i + 1));
                          }}
                        >
                          <ArrowDown aria-hidden className="size-4" />
                        </Button>
                        <Button
                          aria-label={t("ops.tours.removeSlide", { n: i + 1 })}
                          isDisabled={draft.slides.length <= 1}
                          isIconOnly
                          size="sm"
                          variant="danger-soft"
                          onPress={() => {
                            edit(removeSlide(draft, s.key));
                            setAt(Math.max(0, i - 1));
                          }}
                        >
                          <TrashBin aria-hidden className="size-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                  <SlideFields
                    anchors={spotlightOptions}
                    pictures={pictureOptions}
                    readOnly={readOnly}
                    ruStale={!readOnly && russianMayBeStale(loaded, draft, s.key)}
                    slide={s}
                    onCtaLabel={(locale, v) => edit(setCtaLabel(draft, s.key, locale, v))}
                    onPatch={(p) => edit(patchSlide(draft, s.key, p))}
                    onWords={(locale, field, v) => edit(setWords(draft, s.key, locale, field, v))}
                  />
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <aside
          aria-label={t("ops.tours.preview")}
          className="min-w-0 lg:sticky lg:top-4 lg:self-start"
        >
          <Section title={t("ops.tours.preview")}>
            <Choice
              label={t("ops.tours.language")}
              options={TOUR_LOCALES.map((l) => ({ id: l, label: t(`ops.tours.lang.${l}`) }))}
              value={lang}
              onChange={setLang}
            />
            <SlidePreview
              index={Math.min(at, draft.slides.length - 1)}
              lang={lang}
              slide={slide}
              total={draft.slides.length}
            />
          </Section>
        </aside>
      </div>

      <ReasonDialog
        body={t("ops.tours.saveBody")}
        confirmLabel={t("ops.tours.save")}
        error={save.error}
        isOpen={saving}
        isPending={save.isPending}
        title={t("ops.tours.saveTitle")}
        onClose={() => setSaving(false)}
        onConfirm={onSave}
      />
      <ReasonDialog
        danger
        body={t("ops.tours.resetBody")}
        confirmLabel={t("ops.tours.reset")}
        error={reset.error}
        isOpen={resetting}
        isPending={reset.isPending}
        title={t("ops.tours.resetTitle")}
        onClose={() => setResetting(false)}
        onConfirm={onReset}
      />
    </div>
  );
}

type Option = { id: string; label: string };

const dirOf = (locale: TourLocale): "rtl" | "ltr" => (locale === "ar" ? "rtl" : "ltr");

function SlideFields({
  slide,
  readOnly,
  ruStale,
  pictures,
  anchors,
  onPatch,
  onWords,
  onCtaLabel,
}: {
  slide: PlatformTourSlide;
  readOnly: boolean;
  ruStale: boolean;
  pictures: readonly Option[];
  anchors: readonly Option[];
  onPatch: (p: Partial<Pick<PlatformTourSlide, "picture" | "scene" | "spotlight" | "cta">>) => void;
  onWords: (locale: TourLocale, field: "title" | "body", value: string) => void;
  onCtaLabel: (locale: TourLocale, value: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Picker
          isDisabled={readOnly}
          label={t("ops.tours.picture")}
          description={t("ops.tours.pictureHint")}
          options={pictures}
          value={slide.picture ?? NONE}
          onChange={(id) => onPatch({ picture: id ? id : null })}
        />
        <Picker
          isDisabled={readOnly}
          label={t("ops.tours.spotlight")}
          description={t("ops.tours.spotlightHint")}
          options={anchors}
          value={slide.spotlight ?? NONE}
          onChange={(id) => onPatch({ spotlight: id ? id : null })}
        />
      </div>
      <TextField
        isDisabled={readOnly}
        name={`scene-${slide.key}`}
        value={slide.scene ?? ""}
        onChange={(v) => onPatch({ scene: v.trim() ? v.trim() : null })}
      >
        <Label>{t("ops.tours.scene")}</Label>
        <Input dir="ltr" maxLength={80} />
        <Description>{t("ops.tours.sceneHint")}</Description>
      </TextField>
      <div className="grid gap-3 md:grid-cols-2">
        {TOUR_LOCALES.map((locale) => (
          <div key={locale} className="space-y-2">
            <p className="text-sm font-medium">{t(`ops.tours.lang.${locale}`)}</p>
            {locale === "ru" ? (
              <p className="text-xs text-muted">{t("ops.tours.ruOptional")}</p>
            ) : null}
            <TextField
              isDisabled={readOnly}
              name={`title-${slide.key}-${locale}`}
              value={slide.text[locale]?.title ?? ""}
              onChange={(v) => onWords(locale, "title", v)}
            >
              <Label>{t("ops.tours.titleField")}</Label>
              <Input dir={dirOf(locale)} lang={locale} maxLength={80} />
            </TextField>
            <TextField
              isDisabled={readOnly}
              name={`body-${slide.key}-${locale}`}
              value={slide.text[locale]?.body ?? ""}
              onChange={(v) => onWords(locale, "body", v)}
            >
              <Label>{t("ops.tours.bodyField")}</Label>
              <TextArea dir={dirOf(locale)} lang={locale} maxLength={400} rows={3} />
            </TextField>
          </div>
        ))}
      </div>
      {ruStale ? (
        <p className="flex items-start gap-1.5 text-xs text-warning-text" role="status">
          <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>{t("ops.tours.ruStale")}</span>
        </p>
      ) : null}
      {slide.cta ? (
        <div className="space-y-2 rounded-md bg-surface-secondary p-3">
          <p className="text-sm font-medium">{t("ops.tours.cta")}</p>
          <p className="text-xs text-muted" dir="ltr">
            {slide.cta.kind === "route" ? slide.cta.href : slide.cta.action}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {TOUR_LOCALES.map((locale) => (
              <TextField
                key={locale}
                isDisabled={readOnly}
                name={`cta-${slide.key}-${locale}`}
                value={slide.cta!.label[locale] ?? ""}
                onChange={(v) => onCtaLabel(locale, v)}
              >
                <Label>
                  {t("ops.tours.ctaLabel", { language: t(`ops.tours.lang.${locale}`) })}
                </Label>
                <Input dir={dirOf(locale)} lang={locale} maxLength={40} />
              </TextField>
            ))}
          </div>
          {readOnly ? null : (
            <Button size="sm" variant="tertiary" onPress={() => onPatch({ cta: null })}>
              {t("ops.tours.removeCta")}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** What the slide looks like to a person: its picture, then its words in the chosen language. */
function SlidePreview({
  slide,
  index,
  total,
  lang,
}: {
  slide: PlatformTourSlide;
  index: number;
  total: number;
  lang: TourLocale;
}) {
  const { t } = useI18n();
  const { words, from } = previewWords(slide, lang);
  // The language the words are in (English stands in for a language the record has none of).
  const shown: TourLocale = from === "own" ? lang : "en";
  const known = slide.picture && PICTURES.has(slide.picture);
  return (
    <div className="space-y-2">
      <div
        className="space-y-3 rounded-lg border border-separator bg-background p-4"
        dir={dirOf(shown)}
      >
        <div className="mx-auto w-full max-w-[16rem]">
          {known ? (
            <SpotIllustration name={slide.picture as BrandIllustrationName} />
          ) : (
            <div className="grid aspect-[280/240] place-items-center rounded-md bg-surface-secondary text-sm text-muted">
              {t("ops.tours.noPicture")}
            </div>
          )}
        </div>
        <h3
          className="font-heading text-xl font-extrabold uppercase"
          dir="auto"
          lang={words.title ? shown : undefined}
        >
          {words.title || t("ops.tours.titleField")}
        </h3>
        <p className="text-sm text-muted" dir="auto" lang={shown}>
          {words.body}
        </p>
        <p className="text-xs text-muted tabular-nums">
          {t("ops.tours.slideOf", { n: index + 1, total })}
        </p>
      </div>
      {from === "own" ? null : (
        <p className="text-xs text-muted">
          {t(from === "keys" ? "ops.tours.previewKeys" : "ops.tours.previewEnglish")}
        </p>
      )}
    </div>
  );
}
