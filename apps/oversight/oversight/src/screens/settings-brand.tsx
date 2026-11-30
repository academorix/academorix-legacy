import type { BrandSettings, BrandValues, OversightSession } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useBrandSettings,
  useCheckBrandAddress,
  useDiscardBrandDraft,
  useIntentKey,
  usePublishBrand,
  useSaveBrandDraft,
} from "@academorix/oversight-api/react";
import { ArrowRotateRight } from "@gravity-ui/icons";
import {
  Button,
  Description,
  Disclosure,
  FieldError,
  Input,
  Label,
  Switch,
  TextField,
} from "@heroui/react";
import { Segment } from "@heroui-pro/react/segment";
import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { useEditGuard } from "@/components/conflict-guard/conflict-guard";
import { ChoiceCards } from "@/components/fields/fields";
import { QueryState } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { Block, Field, Ltr, SettingsPage, StateChip, useFail } from "@/components/settings/parts";
import { paintBrand } from "@/components/brand/brand";
import {
  contrast,
  cssToRgb,
  hexToRgb,
  rgbToHex,
  WHITE,
  WORDS_MIN,
} from "@/functions/brand-contrast.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { currentMode, type Mode } from "@/functions/theme.function";

import { LOGO_SLOTS, LogoBlock, LogoMark, useLogoUrls, type LogoUrls } from "./settings-brand-logo";

/*
 * Settings: brand (design canvas, boards CcBrandSetup and CcBrandStates). Two panes as the
 * standard's "Editors with a live result" asks: grouped controls and a sticky preview drawn from
 * the unsaved draft, which collapses above the controls on a narrow screen. A draft changes
 * nothing for anyone; Publish changes every official's screens, emails, reports and the public
 * register at once. A colour that fails the contrast gate is adjusted by the theme engine and
 * the editor says what it entered, what it uses and why.
 */

type Surface = "sign_in" | "shell" | "email" | "report" | "register";
const SURFACES: readonly Surface[] = ["sign_in", "shell", "email", "report", "register"];
const HEX = /^#[0-9a-f]{6}$/i;
/** Below this width the preview folds above the controls. */
const WIDE = "(min-width: 1180px)";

function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia?.(WIDE).matches ?? true);
  useEffect(() => {
    const query = window.matchMedia?.(WIDE);
    if (!query) return;
    const on = () => setWide(query.matches);
    query.addEventListener("change", on);
    return () => query.removeEventListener("change", on);
  }, []);
  return wide;
}

const same = (a: BrandValues, b: BrandValues) => JSON.stringify(a) === JSON.stringify(b);

/** What the theme engine chose for the entered colour: the accent and what is measured on it. */
function useUsed(colour: string, font: BrandValues["headingFont"], mode: Mode) {
  const ref = useRef<HTMLDivElement>(null);
  const [used, setUsed] = useState<{ hex: string; ratio: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !HEX.test(colour)) return;
    paintBrand(el, { colour, headingFont: font }, mode);
    const accent = cssToRgb(getComputedStyle(el).getPropertyValue("--accent"));
    const words = cssToRgb(getComputedStyle(el).getPropertyValue("--accent-foreground"));
    setUsed(accent && words ? { hex: rgbToHex(accent), ratio: contrast(accent, words) } : null);
  }, [colour, font, mode]);
  return { ref, used };
}

function Preview({
  values,
  session,
  published,
  surface,
  mode,
  logos,
  previewRef,
}: {
  values: BrandValues;
  session: OversightSession;
  published: boolean;
  surface: Surface;
  mode: Mode;
  /** The logo files chosen in this editor, shown from the unsaved draft. */
  logos: LogoUrls;
  previewRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { t, text } = useI18n();
  const name = text(session.authority.name);
  return (
    <div
      ref={previewRef}
      className={clsx(
        mode,
        "overflow-hidden rounded-surface border border-separator bg-background text-foreground",
      )}
      data-theme={mode}
      role="img"
      aria-label={t("oversight.settings.brand.preview.label", {
        surface: t(`oversight.settings.brand.surface.${surface}`),
      })}
    >
      <div className="flex items-center gap-2.5 border-b border-separator bg-surface px-4 py-3">
        <LogoMark initials={values.markInitials} mode={mode} tone="brand" urls={logos} />
        <span className="font-display text-sm font-semibold">{name}</span>
        {published ? null : (
          <span className="ms-auto text-xs text-muted">
            {t("oversight.settings.brand.preview.draft")}
          </span>
        )}
      </div>
      <div className="space-y-3 p-4 text-sm">
        {surface === "sign_in" ? (
          <>
            <h3 className="type-section-title font-display">
              {t("oversight.settings.brand.preview.signIn.title", { authority: name })}
            </h3>
            <span className="inline-flex min-h-9 items-center rounded-control bg-accent px-4 text-sm font-medium text-accent-foreground">
              {t("oversight.settings.brand.preview.signIn.button")}
            </span>
            <p className="text-xs">
              <span className="text-link underline">
                {t("oversight.settings.brand.preview.signIn.outside", { authority: name })}
              </span>
            </p>
          </>
        ) : surface === "shell" ? (
          <ul className="space-y-1">
            {(["overview", "map", "reports"] as const).map((k, i) => (
              <li
                key={k}
                className={clsx(
                  "rounded-control px-2.5 py-1.5",
                  i === 0
                    ? "border-s-2 border-mark bg-surface-secondary font-semibold"
                    : "text-muted",
                )}
              >
                {t(`oversight.nav.${k}`)}
              </li>
            ))}
          </ul>
        ) : surface === "email" ? (
          <>
            <LogoMark initials={values.markInitials} mode={mode} size="lg" urls={logos} />
            <p className="text-xs text-muted">
              {t("oversight.settings.brand.preview.email.from", { sender: name })}
            </p>
            <h3 className="type-section-title font-display">
              {t("oversight.settings.brand.preview.email.subject")}
            </h3>
            <span className="inline-flex min-h-9 items-center rounded-control bg-accent px-4 text-sm font-medium text-accent-foreground">
              {t("oversight.settings.brand.preview.email.button")}
            </span>
          </>
        ) : surface === "report" ? (
          <>
            <div className="flex items-center gap-3 border-b border-separator pb-3">
              <LogoMark initials={values.markInitials} mode={mode} size="lg" urls={logos} />
              <div className="min-w-0">
                <p className="text-xs text-muted">{values.letterhead.address}</p>
                <p className="text-xs text-muted">{values.letterhead.contact}</p>
              </div>
            </div>
            <h3 className="type-section-title font-display">
              {t("oversight.settings.brand.preview.report.title")}
            </h3>
            <p className="text-xs text-muted">
              {t("oversight.settings.brand.preview.report.note")}
            </p>
          </>
        ) : (
          <>
            <h3 className="type-section-title font-display">
              {t("oversight.settings.brand.preview.register.title")}
            </h3>
            <p className="text-xs text-muted">
              {values.onRegister
                ? t("oversight.settings.brand.preview.register.on")
                : t("oversight.settings.brand.preview.register.off")}
            </p>
          </>
        )}
      </div>
      <p className="border-t border-separator px-4 py-2 text-xs text-muted">
        {t("oversight.settings.brand.preview.powered")}
      </p>
    </div>
  );
}

/*
 * The address table's cells that draw markup are components of their own, defined once here (a component
 * defined inside a screen is a new component on every render).
 */

type AddressRecord = BrandSettings["address"]["records"][number];

function RecordCell({ row }: { row: AddressRecord }) {
  return (
    <span>
      {row.type} · <Ltr>{row.name}</Ltr>
    </span>
  );
}
const recordOf = (r: AddressRecord) => <RecordCell row={r} />;
const recordValueOf = (r: AddressRecord) => <Ltr>{r.value}</Ltr>;

function RecordFoundCell({ row }: { row: AddressRecord }) {
  const { t } = useI18n();
  return (
    <StateChip
      label={t(
        row.found
          ? "oversight.settings.brand.address.foundYes"
          : "oversight.settings.brand.address.foundNo",
      )}
      tone={row.found ? "done" : "waiting"}
    />
  );
}
const recordFoundOf = (r: AddressRecord) => <RecordFoundCell row={r} />;

function AddressBlock({ settings }: { settings: BrandSettings }) {
  const { t } = useI18n();
  const { time, day } = useFmt();
  const check = useCheckBrandAddress();
  const fail = useFail("oversight.settings.error.");
  const a = settings.address;
  const live = a.steps.every((s) => s.state === "done");
  const records: SummaryColumn<AddressRecord>[] = [
    {
      id: "record",
      header: t("oversight.settings.brand.address.record"),
      cell: recordOf,
    },
    {
      id: "value",
      header: t("oversight.settings.brand.address.value"),
      cell: recordValueOf,
    },
    {
      id: "found",
      header: t("oversight.settings.brand.address.found"),
      cell: recordFoundOf,
    },
  ];
  return (
    <Block
      aside={
        <StateChip
          label={t(
            live
              ? "oversight.settings.brand.address.live"
              : "oversight.settings.brand.address.waiting",
          )}
          tone={live ? "done" : "waiting"}
        />
      }
      title={t("oversight.settings.brand.address.title")}
    >
      <Field label={t("oversight.settings.brand.address.officials")}>
        <Ltr>{a.host}</Ltr>
      </Field>
      <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {a.steps.map((s) => (
          <li key={s.step}>
            <StateChip
              label={`${t(`oversight.settings.brand.address.step.${s.step}`)} · ${t(`oversight.settings.signIn.state.${s.state}`)}`}
              tone={s.state === "done" ? "done" : s.state === "current" ? "waiting" : "off"}
            />
          </li>
        ))}
      </ol>
      <SummaryTable
        caption={t("oversight.settings.brand.address.records")}
        columns={records}
        getRowId={(r) => `${r.type}-${r.name}`}
        minWidth={460}
        rows={a.records}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">
          {t("oversight.settings.brand.address.until", { current: a.current })}{" "}
          {t("oversight.settings.brand.address.checkedAt", {
            day: day(a.checkedAt),
            time: time(a.checkedAt),
          })}
        </p>
        {settings.can.edit ? (
          <Button
            isPending={check.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              check.mutate(
                {},
                {
                  onSuccess: () => notify.success(t("oversight.settings.brand.address.checked")),
                  onError: fail,
                },
              )
            }
          >
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("oversight.settings.brand.address.check")}
          </Button>
        ) : null}
      </div>
    </Block>
  );
}

function Editor({
  settings,
  session,
  reload,
}: {
  settings: BrandSettings;
  session: OversightSession;
  /** Asks the server for the brand again and answers its revision. */
  reload: () => Promise<string | undefined>;
}) {
  const { t, text } = useI18n();
  const { n, date, time } = useFmt();
  const wide = useWide();
  const save = useSaveBrandDraft();
  const publish = usePublishBrand();
  const discard = useDiscardBrandDraft();
  // One intent per kind of write while the editor is open (a success renews it): a retry after a
  // lost answer replays the first attempt. A save and a publish go out on the brand as the editor
  // saw it (its revision); a brand another administrator changed meanwhile is "This changed while
  // you were editing", the colour, initials and logos kept.
  const saveKey = useIntentKey();
  const publishKey = useIntentKey();
  const discardKey = useIntentKey();
  const guard = useEditGuard({ revision: settings.revision, reload, intent: saveKey });
  const fail = useFail("oversight.settings.error.");
  const [values, setValues] = useState<BrandValues>(settings.draft);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [surface, setSurface] = useState<Surface>("sign_in");
  const [mode, setMode] = useState<Mode>(currentMode);
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(false);
  const { ref, used } = useUsed(values.colour, values.headingFont, mode);
  const logos = useLogoUrls(values.logo);

  const dirty = !same(values, settings.draft);
  const rgb = hexToRgb(values.colour);
  const entered = rgb ? contrast(rgb, WHITE) : null;
  const adjusted = entered !== null && entered < WORDS_MIN;
  const edit = settings.can.edit;
  const set = (patch: Partial<BrandValues>) => setValues((v) => ({ ...v, ...patch }));
  const error = (field: string) => (errors.includes(field) ? true : undefined);

  const keep = (then?: (revision: string) => void) =>
    save.mutate(
      { ...values, ...guard.field },
      {
        intentKey: saveKey,
        onSuccess: (saved) => {
          guard.saved(saved.revision);
          setErrors([]);
          // A publish right after the save goes out on the revision the save made.
          if (then) then(saved.revision);
          else notify.success(t("oversight.settings.brand.saved"));
        },
        onError: (e) => {
          if (guard.failed(e)) {
            setAsking(false);
            return;
          }
          if (isApiError(e, "invalid_argument") && e.details.length) {
            setErrors(e.details.map((d) => d.field));
            setAsking(false);
          } else fail(e);
        },
      },
    );
  const send = (revision?: string) =>
    publish.mutate(revision === undefined ? { ...guard.field } : { revision }, {
      intentKey: publishKey,
      onSuccess: (published) => {
        guard.saved(published.revision);
        notify.success(t("oversight.settings.brand.published"));
        setAsking(false);
      },
      onError: (e) => {
        setAsking(false);
        if (!guard.failed(e)) fail(e);
      },
    });

  const preview = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segment
          aria-label={t("oversight.settings.brand.preview.surface")}
          selectedKey={surface}
          size="sm"
          onSelectionChange={(key) => setSurface(key as Surface)}
        >
          {SURFACES.map((s) => (
            <Segment.Item key={s} id={s}>
              {t(`oversight.settings.brand.surface.${s}`)}
            </Segment.Item>
          ))}
        </Segment>
        <Segment
          aria-label={t("oversight.settings.brand.preview.mode")}
          selectedKey={mode}
          size="sm"
          onSelectionChange={(key) => setMode(key === "light" ? "light" : "dark")}
        >
          <Segment.Item id="light">{t("oversight.settings.brand.preview.light")}</Segment.Item>
          <Segment.Item id="dark">{t("oversight.settings.brand.preview.dark")}</Segment.Item>
        </Segment>
      </div>
      <Preview
        logos={logos}
        mode={mode}
        previewRef={ref}
        published={settings.published !== null}
        session={session}
        surface={surface}
        values={values}
      />
      <div className="space-y-2 rounded-surface bg-surface p-3 text-sm shadow-surface">
        <p className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">{t("oversight.settings.brand.preview.readable")}</span>
          <StateChip
            label={t(
              adjusted
                ? "oversight.settings.brand.check.adjusted"
                : "oversight.settings.brand.check.passes",
            )}
            tone={adjusted ? "waiting" : "done"}
          />
        </p>
        <p className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">{t("oversight.settings.brand.preview.status")}</span>
          <StateChip label={t("oversight.settings.brand.check.locked")} tone="off" />
        </p>
        <p className="text-xs text-muted">
          {t("oversight.settings.brand.preview.publishing", { count: n(settings.officials) })}
        </p>
      </div>
    </div>
  );

  return (
    <SettingsPage
      wide
      actions={
        edit ? (
          <>
            <Button
              isDisabled={!dirty && settings.changes === 0}
              isPending={discard.isPending}
              size="sm"
              variant="tertiary"
              onPress={() =>
                discard.mutate(
                  {},
                  {
                    intentKey: discardKey,
                    onSuccess: (s) => {
                      guard.saved(s.revision);
                      setValues(s.draft);
                      setErrors([]);
                      notify.success(t("oversight.settings.brand.discarded"));
                    },
                    onError: fail,
                  },
                )
              }
            >
              {t("oversight.settings.brand.discard")}
            </Button>
            <Button
              isDisabled={!dirty || guard.changed}
              isPending={save.isPending}
              size="sm"
              variant="secondary"
              onPress={() => keep()}
            >
              {t("oversight.settings.brand.save")}
            </Button>
            <Button
              isDisabled={
                !settings.can.publish ||
                guard.changed ||
                (!dirty && settings.changes === 0) ||
                !HEX.test(values.colour)
              }
              size="sm"
              variant="primary"
              onPress={() => setAsking(true)}
            >
              {t("oversight.settings.brand.publish")}
            </Button>
          </>
        ) : null
      }
      description={
        <span className="flex flex-wrap items-center gap-2">
          {t("oversight.settings.brand.description", { authority: text(session.authority.name) })}
          <StateChip
            label={
              settings.published === null
                ? t("oversight.settings.brand.status.none")
                : dirty || settings.changes > 0
                  ? t("oversight.settings.brand.status.draft", {
                      count: dirty ? Math.max(settings.changes, 1) : settings.changes,
                    })
                  : t("oversight.settings.brand.status.published")
            }
            tone={settings.published === null || dirty || settings.changes > 0 ? "waiting" : "done"}
          />
        </span>
      }
      title={t("oversight.settings.nav.brand")}
    >
      {guard.notice}
      {!wide ? (
        <Disclosure isExpanded={open} onExpandedChange={setOpen}>
          <Disclosure.Heading>
            <Disclosure.Trigger className="flex w-full items-center gap-2 text-start">
              <span className="min-w-0 flex-1">{t("oversight.settings.brand.preview.title")}</span>
              <Disclosure.Indicator className="ms-0 shrink-0" />
            </Disclosure.Trigger>
          </Disclosure.Heading>
          <Disclosure.Content>
            <Disclosure.Body className="p-0 pt-3">{preview}</Disclosure.Body>
          </Disclosure.Content>
        </Disclosure>
      ) : null}
      <div className={clsx("gap-6", wide && "grid grid-cols-[minmax(0,1fr)_minmax(0,28rem)]")}>
        <div className="min-w-0 space-y-5">
          <LogoBlock
            canEdit={edit}
            invalid={LOGO_SLOTS.filter((slot) => errors.includes(`logo.${slot}`))}
            urls={logos}
            values={values}
            onChange={(logo) => set({ logo })}
          />

          <Block title={t("oversight.settings.brand.mark.title")}>
            <TextField
              className="w-full max-w-48"
              isDisabled={!edit}
              isInvalid={error("markInitials")}
              maxLength={3}
              value={values.markInitials}
              onChange={(v) => set({ markInitials: v.toUpperCase() })}
            >
              <Label>{t("oversight.settings.brand.mark.initials")}</Label>
              <Input className="text-base sm:text-sm" dir="ltr" />
              <Description>{t("oversight.settings.brand.mark.hint")}</Description>
              <FieldError>{t("oversight.settings.brand.mark.error")}</FieldError>
            </TextField>
            <p className="text-xs text-muted">{t("oversight.settings.brand.mark.note")}</p>
          </Block>

          <Block title={t("oversight.settings.brand.colour.title")}>
            <div className="flex flex-wrap items-end gap-3">
              <span
                aria-hidden
                className="size-10 shrink-0 rounded-control border border-separator"
                style={{ background: HEX.test(values.colour) ? values.colour : "transparent" }}
              />
              <TextField
                className="w-40"
                isDisabled={!edit}
                isInvalid={error("colour") || (values.colour !== "" && !HEX.test(values.colour))}
                value={values.colour}
                onChange={(v) => set({ colour: v.startsWith("#") ? v : `#${v}` })}
              >
                <Label>{t("oversight.settings.brand.colour.hex")}</Label>
                <Input className="text-base sm:text-sm" dir="ltr" maxLength={7} />
                <FieldError>{t("oversight.settings.brand.colour.error")}</FieldError>
              </TextField>
            </div>
            <p className="text-sm font-medium">{t("oversight.settings.brand.colour.readable")}</p>
            <ul className="space-y-2 text-sm">
              <li className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {t("oversight.settings.brand.colour.words")}
                  <span className="block text-xs text-muted">
                    {entered === null
                      ? t("oversight.settings.brand.colour.invalid")
                      : t("oversight.settings.brand.colour.ratio", {
                          ratio: n(Math.round(entered * 10) / 10),
                          min: n(WORDS_MIN),
                        })}
                  </span>
                </span>
                <StateChip
                  label={t(
                    adjusted
                      ? "oversight.settings.brand.check.adjusted"
                      : "oversight.settings.brand.check.passes",
                  )}
                  tone={adjusted ? "waiting" : "done"}
                />
              </li>
              {adjusted && used ? (
                <li>
                  <Notice kind="info" title={t("oversight.settings.brand.colour.adjusted")}>
                    {t("oversight.settings.brand.colour.adjustedWhy", {
                      entered: values.colour.toUpperCase(),
                      ratio: n(Math.round((entered ?? 0) * 10) / 10),
                      used: used.hex.toUpperCase(),
                      usedRatio: n(Math.round(used.ratio * 10) / 10),
                    })}
                  </Notice>
                </li>
              ) : null}
              <li className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {t("oversight.settings.brand.colour.status")}
                  <span className="block text-xs text-muted">
                    {t("oversight.settings.brand.colour.statusWhy")}
                  </span>
                </span>
                <StateChip label={t("oversight.settings.brand.check.locked")} tone="off" />
              </li>
            </ul>
          </Block>

          <Block title={t("oversight.settings.brand.font.title")}>
            <ChoiceCards
              columns={3}
              label={t("oversight.settings.brand.font.label")}
              options={settings.fonts.map((f) => ({
                id: f,
                label: t(`oversight.settings.brand.font.${f}`),
                description: t(`oversight.settings.brand.font.${f}.faces`),
              }))}
              value={values.headingFont}
              onChange={(f) => set({ headingFont: f })}
            />
            <p className="text-xs text-muted">{t("oversight.settings.brand.font.note")}</p>
          </Block>

          <Block title={t("oversight.settings.brand.letter.title")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                isDisabled={!edit}
                isInvalid={error("letterhead.address")}
                value={values.letterhead.address}
                onChange={(v) => set({ letterhead: { ...values.letterhead, address: v } })}
              >
                <Label>{t("oversight.settings.brand.letter.address")}</Label>
                <Input className="text-base sm:text-sm" />
                <FieldError>{t("oversight.settings.brand.letter.error")}</FieldError>
              </TextField>
              <TextField
                isDisabled={!edit}
                isInvalid={error("letterhead.contact")}
                value={values.letterhead.contact}
                onChange={(v) => set({ letterhead: { ...values.letterhead, contact: v } })}
              >
                <Label>{t("oversight.settings.brand.letter.contact")}</Label>
                <Input className="text-base sm:text-sm" />
                <FieldError>{t("oversight.settings.brand.letter.error")}</FieldError>
              </TextField>
            </div>
            <p className="text-xs text-muted">{t("oversight.settings.brand.letter.note")}</p>
          </Block>

          <Block title={t("oversight.settings.brand.public.title")}>
            {(
              [
                ["onRegister", settings.hosts.register, "register"],
                ["onPortal", settings.hosts.portal, "portal"],
              ] as const
            ).map(([key, host, word]) => (
              <Switch
                key={key}
                className="w-full"
                isDisabled={!edit}
                isSelected={values[key]}
                onChange={(on: boolean) => set({ [key]: on })}
              >
                <Switch.Content className="flex w-full items-center justify-between gap-4">
                  <span className="min-w-0">
                    <Label className="block text-sm font-medium">
                      {t(`oversight.settings.brand.public.${word}`)}
                    </Label>
                    <span className="block text-xs text-muted">
                      <Ltr>{host}</Ltr> · {t(`oversight.settings.brand.public.${word}Note`)}
                    </span>
                  </span>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                </Switch.Content>
              </Switch>
            ))}
          </Block>

          <AddressBlock settings={settings} />

          <Block
            aside={
              <StateChip
                label={t(
                  settings.sender.signed
                    ? "oversight.settings.brand.sender.signed"
                    : "oversight.settings.brand.sender.waiting",
                )}
                tone={settings.sender.signed ? "done" : "waiting"}
              />
            }
            title={t("oversight.settings.brand.sender.title")}
          >
            <dl className="grid gap-3 sm:grid-cols-2">
              <Field label={t("oversight.settings.brand.sender.replyTo")}>
                <Ltr>{settings.sender.replyTo}</Ltr>
                <span className="block text-xs text-muted">
                  {t("oversight.settings.brand.sender.confirmed", {
                    date: date(settings.sender.confirmedOn),
                  })}
                </span>
              </Field>
              <Field label={t("oversight.settings.brand.sender.from")}>
                <Ltr>{settings.sender.from}</Ltr>
              </Field>
            </dl>
            {settings.sender.signed ? null : (
              <p className="text-xs text-muted">
                {t("oversight.settings.brand.sender.fallback", {
                  address: settings.sender.fallback,
                })}
              </p>
            )}
          </Block>

          <Block title={t("oversight.settings.brand.versions.title")}>
            {settings.versions.length === 0 ? (
              <p className="text-sm text-muted">{t("oversight.settings.brand.versions.none")}</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {settings.versions.map((v) => (
                  <li key={v.version} className="flex flex-wrap items-center gap-3">
                    <span
                      aria-hidden
                      className="size-4 rounded-mark border border-separator"
                      style={{ background: v.colour }}
                    />
                    <span className="font-medium">
                      {t("oversight.settings.brand.versions.version", { version: v.version })}
                    </span>
                    <span className="text-muted">
                      {date(v.publishedAt)} {time(v.publishedAt)} · {text(v.by.name)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted">{t("oversight.settings.brand.versions.note")}</p>
          </Block>
        </div>
        {wide ? <div className="sticky top-0 self-start">{preview}</div> : null}
      </div>

      <OverlayConfirm
        body={
          <ul className="list-disc space-y-1 ps-5 text-sm">
            {(
              [
                "oversight.settings.brand.publishing.shell",
                "oversight.settings.brand.publishing.wall",
                "oversight.settings.brand.publishing.email",
                "oversight.settings.brand.publishing.reports",
                "oversight.settings.brand.publishing.register",
              ] as const
            ).map((k) => (
              <li key={k}>{t(k, { count: n(settings.officials) })}</li>
            ))}
            {adjusted && used ? (
              <li>
                {t("oversight.settings.brand.publishing.adjusted", {
                  entered: values.colour.toUpperCase(),
                  used: used.hex.toUpperCase(),
                })}
              </li>
            ) : null}
          </ul>
        }
        confirmLabel={t("oversight.settings.brand.publish")}
        isOpen={asking}
        isPending={save.isPending || publish.isPending}
        title={t("oversight.settings.brand.publishTitle")}
        onCancel={() => setAsking(false)}
        onConfirm={() => (dirty ? keep((revision) => send(revision)) : send())}
      />
    </SettingsPage>
  );
}

export function BrandSection({ session }: { session: OversightSession }) {
  const brand = useBrandSettings();
  return (
    <QueryState query={brand} rows={12}>
      {(settings) => (
        <Editor
          reload={async () => (await brand.refetch()).data?.revision}
          session={session}
          settings={settings}
        />
      )}
    </QueryState>
  );
}
