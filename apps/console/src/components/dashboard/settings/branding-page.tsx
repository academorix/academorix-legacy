import { useTrack } from "@academorix/analytics/react";
import { isApiError, type FileRef, type TenantThemeInputWire } from "@academorix/api";
import {
  useFlag,
  useMarketingSettings,
  useReplyToVerification,
  useSaveTenantTheme,
  useTenantTheme,
} from "@academorix/api/react";
import {
  EMPTY_TENANT_THEME,
  missingScripts,
  parseColor as parseThemeColor,
  previewTheme,
  RADIUS_STEP_IDS,
  readTenantTheme,
  toHex,
  type Finding,
  type FindingSubject,
  type ModePreference,
  type RadiusStep,
  type TenantThemeInput,
} from "@academorix/theming";
import { useTenant } from "@academorix/tenancy";
import {
  Button,
  ColorArea,
  ColorField,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  Description,
  Input,
  Label,
  parseColor,
  Switch,
  TextField,
} from "@heroui/react";
import { BrandStatusNote } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import { ArrowRotateLeft, CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { motion, useReducedMotion } from "motion/react";
import { useDeferredValue, useMemo, useState } from "react";

import { brandingHealth } from "@/lib/branding-health";
import { suggestLogoSlot, type LogoSlot } from "@/lib/logo-slot";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { THEME_DEFS } from "@/lib/theme-defs";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { ViewSegment } from "../layout/view-segment";
import { EnumCombobox } from "../pickers";
import { ErrorNote, FormSkeleton } from "../ui";
import { BrandingPreview } from "./branding-preview";
import { FrameworkCards } from "./framework/framework-page";
import { BrandingAreaNav } from "./branding-area-nav";
import { ContextualSaveBar, ReadOnlyNote, SettingsCard, SettingsPage } from "./kit";
import { ReplyToVerificationCard } from "./reply-to-card";

/*
 * Settings → Branding (spec 043, requirement 7): the academy's Tenant Theme Input — logo pair,
 * primary + accent colour, corners, typeface, default mode and the mode lock — with a live
 * preview of the console, the phone app and an email computed from the UNSAVED input, the
 * contrast findings beside the control that caused them, an idempotent save, server refusals
 * mapped back to their control, and "Reset to Academorix defaults" behind a confirmation.
 *
 * Branding is on every plan (owner, 2026-10-04); the plan capability `academyBranding`
 * (spec 042, `useFlag`) can gate it per plan later — off, the page renders nothing.
 * It is the Custom Page of the settings key `branding.theme` (stored in the Settings Service;
 * saved through `PATCH /tenancy/theme`, which validates, gates by plan and audits).
 */

const toWire = (t: TenantThemeInput): TenantThemeInputWire => ({
  logo: { ...t.logo },
  favicon: t.favicon,
  primary: t.primary,
  accent: t.accent,
  radius: t.radius,
  fontId: t.fontId,
  defaultMode: t.defaultMode,
  allowUserMode: t.allowUserMode,
});

/** Which control a finding belongs beside (7.3). */
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

function controlOf(
  f: Pick<Finding, "subject">,
): "primary" | "accent" | "fontId" | "radius" | "defaultMode" | "logo" | "favicon" {
  const s = f.subject;
  if (
    s === "primary" ||
    s === "accent" ||
    s === "fontId" ||
    s === "radius" ||
    s === "defaultMode" ||
    s === "logo" ||
    s === "favicon"
  )
    return s;
  // Contrast findings name a token pair: the academy-accent family, links and keylines come
  // from the accent colour; everything else (accent family, focus, tinted neutrals) from primary.
  return /^token:(academy-accent|link|mark|keyline)/.test(s) ? "accent" : "primary";
}

export function BrandingSettingsPage() {
  const { t } = useI18n();
  const view = useTenantTheme();
  const enabled = useFlag("academyBranding");
  if (!enabled) return null;
  return (
    <SettingsPage
      description={t("theming.branding.description")}
      title={t("theming.branding.title")}
    >
      <BrandingAreaNav />
      {view.isPending ? (
        <FormSkeleton label={t("console.settings.loading")} rows={6} />
      ) : view.isError ? (
        <ErrorNote error={view.error} onRetry={() => void view.refetch()} />
      ) : (
        <BrandingEditor
          key={JSON.stringify(view.data.theme)}
          canEdit={view.data.canEdit}
          saved={readTenantTheme(view.data.theme) ?? EMPTY_TENANT_THEME}
        />
      )}
      {/* spec 057 V.12: the academy home-screen icon and its "members can change it" lock. */}
      <FrameworkCards groups={["icon"]} page="appearance" scope="tenant" />
      {/* spec 057 V.7: email sender and reply-to, then the code that confirms the reply-to. */}
      <FrameworkCards groups={["email"]} page="branding" scope="tenant" />
      <ReplyToVerificationCard />
      {/* spec 057 V.18: the push short name and its switch (and the operator's fallback). */}
      <FrameworkCards groups={["platform", "push"]} page="branding" scope="tenant" />
    </SettingsPage>
  );
}

function BrandingEditor({ saved, canEdit }: { saved: TenantThemeInput; canEdit: boolean }) {
  const { t } = useI18n();
  const { resolvedTheme } = useTheme();
  const { tenant } = useTenant();
  const track = useTrack();
  const save = useSaveTenantTheme();
  const [draft, setDraft] = useState<TenantThemeInput>(saved);
  const [serverFindings, setServerFindings] = useState<
    Pick<Finding, "code" | "subject" | "expected">[]
  >([]);
  const [confirmReset, setConfirmReset] = useState(false);
  // #16: the slot an uploaded logo's brightness suggests, per slot it was dropped into.
  const [looks, setLooks] = useState<Record<LogoSlot, LogoSlot | null>>({
    light: null,
    dark: null,
  });
  const [uploads, setUploads] = useState<Record<"light" | "dark" | "favicon", FileRef | null>>({
    light: null,
    dark: null,
    favicon: null,
  });
  const reduce = useReducedMotion();

  // 7.2: recompute on every edit; the deferred value keeps typing responsive (well under 100 ms).
  const deferred = useDeferredValue(draft);
  const output = useMemo(
    () =>
      previewTheme(
        deferred,
        { mode: resolvedTheme, preset: "academy", textSize: "md" },
        THEME_DEFS,
      ),
    [deferred, resolvedTheme],
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const set = (patch: Partial<TenantThemeInput>) => {
    setServerFindings([]);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const findings = [
    ...serverFindings,
    // A status colour moving away from the brand is information, shown once as <BrandStatusNote>.
    ...output.findings.filter(
      (f) =>
        f.code !== "BRAND_TENANT_STATUS_SHIFTED" &&
        (f.code !== "CONTRAST_ADJUSTED" || f.mode === resolvedTheme),
    ),
  ];
  const at = (control: ReturnType<typeof controlOf>) =>
    findings.filter((f) => controlOf(f) === control);

  const onSave = () =>
    save.mutate(
      { theme: toWire(draft) },
      {
        onSuccess: () => {
          notify.success(t("theming.branding.saved"));
          track("branding_saved", {
            has_logo_dark: !!draft.logo.dark,
            radius: draft.radius,
            font: draft.fontId ?? "baseline",
            mode_locked: !draft.allowUserMode,
            findings: output.findings.length,
          });
        },
        onError: (e) => {
          // 7.5: keep the draft, show the server's finding at its control.
          if (isApiError(e, "invalid_argument") && e.details.length)
            setServerFindings(
              e.details.map((d) => ({
                code: d.message as Finding["code"],
                subject: d.field as FindingSubject,
              })),
            );
          notify.danger(t("theming.branding.saveFailed"));
        },
      },
    );

  const fontOptions = [
    { id: "", label: t("theming.branding.font.default") },
    ...THEME_DEFS.fonts.list.map((f) => {
      const missing = missingScripts(f);
      return {
        id: f.id,
        label: f.label,
        // 10.3: coverage as a label on the option; the missing script falls back to the default.
        description: missing.length
          ? t("theming.branding.font.missing", {
              scripts: missing.map((s) => t(`theming.script.${s}`)).join(", "),
            })
          : undefined,
      };
    }),
  ];

  return (
    <div className="space-y-5">
      {!canEdit ? <ReadOnlyNote>{t("theming.branding.readOnly")}</ReadOnlyNote> : null}

      <BrandingHealthCard findingCodes={output.findings.map((f) => f.code)} logo={draft.logo} />

      <SettingsCard
        helper={t("theming.branding.preview.helper")}
        title={t("theming.branding.preview.title")}
      >
        <motion.div
          key={output.hash}
          animate={{ opacity: 1 }}
          initial={{ opacity: reduce ? 1 : 0.6 }}
          transition={{ duration: reduce ? 0 : 0.24 }}
        >
          <BrandingPreview academyName={tenant?.name ?? ""} mode={resolvedTheme} output={output} />
        </motion.div>
      </SettingsCard>

      <SettingsCard
        helper={t("theming.branding.logo.helper")}
        title={t("theming.branding.logo.title")}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {(["light", "dark"] as const).map((m) => (
            <div key={m} className="space-y-3">
              {/* An upload (`brand_logo`) or an https address; the save attaches the upload. */}
              <FileDropzone
                accept={LOGO_TYPES}
                isDisabled={!canEdit}
                label={t(`theming.branding.logo.${m}`)}
                purpose="brand_logo"
                value={uploads[m]}
                onChange={(f) => {
                  setUploads((u) => ({ ...u, [m]: f }));
                  set({ logo: { ...draft.logo, [m]: f?.id ?? null } });
                  if (!f) setLooks((l) => ({ ...l, [m]: null }));
                }}
                onPreviewChange={(url) => {
                  if (url)
                    void suggestLogoSlot(url).then((s) => setLooks((l) => ({ ...l, [m]: s })));
                }}
              />
              {looks[m] && looks[m] !== m && uploads[m] ? (
                <div className="flex flex-wrap items-center gap-2" role="status">
                  <p className="type-small text-muted">
                    {t(`console.onb.branding.logoLooks.${looks[m]}`)}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      const other = looks[m]!;
                      setUploads((u) => ({ ...u, [other]: u[m], [m]: null }));
                      set({ logo: { ...draft.logo, [other]: draft.logo[m], [m]: null } });
                      setLooks({ light: null, dark: null });
                    }}
                  >
                    {t(`theming.branding.logo.moveTo.${looks[m]}`)}
                  </Button>
                </div>
              ) : null}
              <TextField
                isDisabled={!canEdit}
                isInvalid={at("logo").length > 0}
                value={draft.logo[m]?.startsWith("fil_") ? "" : (draft.logo[m] ?? "")}
                onChange={(v) => set({ logo: { ...draft.logo, [m]: v.trim() || null } })}
              >
                <Label>{t("theming.branding.logo.or")}</Label>
                <Input
                  dir="ltr"
                  inputMode="url"
                  placeholder="https://" /* i18n-ignore: URL scheme */
                />
                <Description>
                  {m === "dark" && output.logo.darkDerived
                    ? t("theming.branding.logo.derived")
                    : t("theming.branding.logo.hint")}
                </Description>
              </TextField>
            </div>
          ))}
        </div>
        <FindingList findings={at("logo")} />
      </SettingsCard>

      <SettingsCard
        helper={t("theming.branding.favicon.helper")}
        title={t("theming.branding.favicon.title")}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {/* Same upload purpose as the logo: attached to the academy and published once clean. */}
          <FileDropzone
            accept={LOGO_TYPES}
            isDisabled={!canEdit}
            label={t("theming.branding.favicon.title")}
            purpose="brand_logo"
            value={uploads.favicon}
            onChange={(f) => {
              setUploads((u) => ({ ...u, favicon: f }));
              set({ favicon: f?.id ?? null });
            }}
          />
          <TextField
            isDisabled={!canEdit}
            isInvalid={at("favicon").length > 0}
            value={draft.favicon?.startsWith("fil_") ? "" : (draft.favicon ?? "")}
            onChange={(v) => set({ favicon: v.trim() || null })}
          >
            <Label>{t("theming.branding.logo.or")}</Label>
            <Input dir="ltr" inputMode="url" placeholder="https://" /* i18n-ignore: URL scheme */ />
            <Description>{t("theming.branding.favicon.hint")}</Description>
          </TextField>
        </div>
        <FindingList findings={at("favicon")} />
      </SettingsCard>

      <SettingsCard
        helper={t("theming.branding.colours.helper")}
        title={t("theming.branding.colours.title")}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <ColorControl
            description={t("theming.branding.primary.description")}
            emptyLabel={t("theming.branding.default")}
            findings={at("primary")}
            isDisabled={!canEdit}
            label={t("theming.branding.primary")}
            value={draft.primary}
            onChange={(primary) => set({ primary })}
          />
          <ColorControl
            description={t("theming.branding.accent.description")}
            emptyLabel={t("theming.branding.derived")}
            findings={at("accent")}
            isDisabled={!canEdit}
            label={t("theming.branding.accent")}
            value={draft.accent}
            onChange={(accent) => set({ accent })}
          />
        </div>
        <BrandStatusNote colours={[draft.primary, draft.accent]} />
      </SettingsCard>

      <SettingsCard title={t("theming.branding.shape.title")}>
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="type-small font-medium">{t("theming.branding.radius")}</p>
            <ViewSegment<RadiusStep>
              ariaLabel={t("theming.branding.radius")}
              options={RADIUS_STEP_IDS.map((r) => ({
                id: r,
                label: t(`theming.branding.radius.${r}`),
                isDisabled: !canEdit,
              }))}
              value={draft.radius}
              onChange={(radius) => set({ radius })}
            />
          </div>
          <EnumCombobox
            errorMessage={
              at("fontId").length ? t("theming.finding.BRAND_TENANT_FONT_UNKNOWN") : undefined
            }
            isDisabled={!canEdit}
            label={t("theming.branding.font")}
            options={fontOptions}
            value={draft.fontId ?? ""}
            onChange={(id) => set({ fontId: id || null })}
          />
        </div>
      </SettingsCard>

      <SettingsCard title={t("theming.branding.mode.title")}>
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="type-small font-medium">{t("theming.branding.defaultMode")}</p>
            <ViewSegment<ModePreference>
              ariaLabel={t("theming.branding.defaultMode")}
              options={(["light", "dark", "system"] as const).map((m) => ({
                id: m,
                label: t(`theming.mode.${m}`),
                isDisabled: !canEdit,
              }))}
              value={draft.defaultMode}
              onChange={(defaultMode) => set({ defaultMode })}
            />
          </div>
          <Switch
            isDisabled={!canEdit}
            isSelected={draft.allowUserMode}
            onChange={(allowUserMode) => set({ allowUserMode })}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("theming.branding.allowUserMode")}</Label>
              <Description>{t("theming.branding.allowUserMode.description")}</Description>
            </Switch.Content>
          </Switch>
        </div>
      </SettingsCard>

      <SettingsCard title={t("theming.findings.title")}>
        {output.findings.some((f) => f.code.startsWith("CONTRAST_")) ? (
          <FindingList findings={output.findings.filter((f) => f.code.startsWith("CONTRAST_"))} />
        ) : (
          <p className="type-small text-muted">{t("theming.findings.none")}</p>
        )}
      </SettingsCard>

      {canEdit ? (
        <div className="flex justify-end">
          <Button variant="tertiary" onPress={() => setConfirmReset(true)}>
            <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("theming.branding.reset")}
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        isOpen={confirmReset}
        spec={{
          title: t("theming.branding.reset.title"),
          body: t("theming.branding.reset.body"),
          confirmLabel: t("theming.branding.reset.confirm"),
          tone: "danger",
        }}
        onConfirm={() =>
          save.mutateAsync({ theme: null }).then(() => {
            setDraft(EMPTY_TENANT_THEME);
            notify.success(t("theming.branding.saved"));
          })
        }
        onOpenChange={setConfirmReset}
      />
      <ContextualSaveBar
        dirty={dirty && canEdit}
        saving={save.isPending}
        onDiscard={() => setDraft(saved)}
        onSave={onSave}
      />
    </div>
  );
}

/** V.46 / spec 057 O2: what still stops the academy looking like itself; icon + text, never colour alone. */
function BrandingHealthCard({
  logo,
  findingCodes,
}: {
  logo: TenantThemeInput["logo"];
  findingCodes: readonly string[];
}) {
  const { t } = useI18n();
  // The email identity lives in marketing settings; without access the email checks are skipped.
  const marketing = useMarketingSettings();
  // The reply-to on academy email is the branding address, used only once confirmed by code.
  const replyTo = useReplyToVerification();
  const checks = brandingHealth({
    logo,
    findingCodes,
    email: marketing.data
      ? { fromName: marketing.data.emailFromName, replyTo: marketing.data.emailReplyTo }
      : null,
    replyToStatus: replyTo.data?.status ?? null,
  });
  const open = checks.filter((c) => !c.ok).length;
  return (
    <SettingsCard
      helper={
        open ? t("theming.health.helper.open", { count: open }) : t("theming.health.helper.done")
      }
      title={t("theming.health.title")}
    >
      <ul className="space-y-2" data-testid="branding-health">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2 type-small">
            {c.ok ? (
              <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
            ) : (
              <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            )}
            <span>
              <span className="sr-only">
                {c.ok ? t("theming.health.status.ok") : t("theming.health.status.todo")}
              </span>{" "}
              {t(`theming.health.${c.id}.${c.ok ? "ok" : "todo"}`)}
            </span>
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}

function FindingList({
  findings,
}: {
  findings: readonly Pick<Finding, "code" | "subject" | "expected" | "mode">[];
}) {
  const { t } = useI18n();
  if (!findings.length) return null;
  return (
    <ul className="mt-2 space-y-1" data-testid="branding-findings">
      {findings.map((f, i) => (
        <li
          key={`${f.code}-${f.subject}-${f.mode ?? ""}-${i}`}
          className="type-small flex gap-1.5 text-muted"
        >
          <span aria-hidden>
            {f.code === "CONTRAST_ADJUSTED" || f.code === "BRAND_TENANT_LINK_DERIVED" ? "ℹ" : "⚠"}
          </span>
          <span>
            {t.dynamic(`theming.finding.${f.code}`, f.code, {
              colour: f.expected ? t.dynamic(`theming.semantic.${f.expected}`, f.expected) : "",
              mode: f.mode ? t(`theming.mode.${f.mode}`) : "",
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ColorControl({
  label,
  description,
  emptyLabel,
  value,
  onChange,
  findings,
  isDisabled,
}: {
  label: string;
  description: string;
  emptyLabel: string;
  value: string | null;
  onChange: (v: string | null) => void;
  findings: readonly Pick<Finding, "code" | "subject" | "expected" | "mode">[];
  isDisabled: boolean;
}) {
  const { t } = useI18n();
  // React Aria colours are sRGB: the hex goes in, the theming core normalises to oklch on save.
  const hex = useMemo(() => {
    if (!value) return null;
    try {
      return parseColor(value.startsWith("#") ? value : toHexSafe(value));
    } catch {
      return null;
    }
  }, [value]);
  return (
    <div className="space-y-2">
      <ColorPicker
        value={hex ?? parseColor("#7f7f7f")}
        onChange={(c) => onChange(c.toString("hex"))}
      >
        <ColorPicker.Trigger className="w-full justify-start gap-3" isDisabled={isDisabled}>
          <ColorSwatch size="lg" />
          <span className="text-start">
            <Label className="block">{label}</Label>
            <span className="type-small block text-muted">
              {value ? hex?.toString("hex") : emptyLabel}
            </span>
          </span>
        </ColorPicker.Trigger>
        <ColorPicker.Popover className="gap-2">
          <ColorArea
            aria-label={label}
            className="max-w-full"
            colorSpace="hsb"
            xChannel="saturation"
            yChannel="brightness"
          >
            <ColorArea.Thumb />
          </ColorArea>
          <ColorSlider aria-label={label} channel="hue" className="px-1" colorSpace="hsb">
            <ColorSlider.Track>
              <ColorSlider.Thumb />
            </ColorSlider.Track>
          </ColorSlider>
        </ColorPicker.Popover>
      </ColorPicker>
      <div className="flex items-end gap-2">
        <ColorField
          // Uncontrolled, re-seeded when the colour changes elsewhere (the picker, a reset).
          key={value ?? "none"}
          aria-label={label}
          className="flex-1"
          defaultValue={hex}
          isDisabled={isDisabled}
          isInvalid={findings.some(
            (f) => f.code.startsWith("BRAND_TENANT_") && f.code !== "BRAND_TENANT_LINK_DERIVED",
          )}
          onChange={(c) => {
            if (c) onChange(c.toString("hex"));
          }}
        >
          <ColorField.Group variant="secondary">
            <ColorField.Input dir="ltr" placeholder="#0E7C66" />
          </ColorField.Group>
        </ColorField>
        {value ? (
          <Button isDisabled={isDisabled} size="sm" variant="ghost" onPress={() => onChange(null)}>
            {t("theming.branding.useDefault")}
          </Button>
        ) : null}
      </div>
      <p className="type-small text-muted">{description}</p>
      <FindingList findings={findings} />
    </div>
  );
}

/** oklch → hex for the picker (stored values are oklch after a save). */
function toHexSafe(v: string): string {
  const c = parseThemeColor(v);
  return c ? toHex({ ...c, alpha: 1 }) : "#7f7f7f";
}
