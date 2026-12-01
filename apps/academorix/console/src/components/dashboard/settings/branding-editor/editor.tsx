import { useTrack } from "@academorix/analytics/react";
import { isApiError } from "@academorix/api";
import { useSaveTenantTheme } from "@academorix/api/react";
import {
  EMPTY_TENANT_THEME,
  missingScripts,
  previewTheme,
  type Finding,
  type FindingSubject,
  type ModePreference,
  type TenantThemeInput,
} from "@academorix/theming";
import { useTenant } from "@academorix/tenancy";
import { Button, Card, Description, Disclosure, Label, Switch } from "@heroui/react";
import { BrandStatusNote } from "@/components/platform";
import { BrandIconSlot, BrandLogoSlots } from "@/components/platform/brand-logo-slots";
import { notify } from "@/components/platform/notify";
import { ArrowRotateLeft, ChevronDown } from "@gravity-ui/icons";
import { useDeferredValue, useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { useTheme } from "@/components/theme/theme";
import { THEME_DEFS } from "@/functions/theme-defs.function";

import { ConfirmDialog, useMediaQuery } from "#components/dashboard/crud/index";
import { ViewSegment } from "#components/dashboard/layout/view-segment";
import { EnumCombobox } from "#components/dashboard/pickers/index";
import { BrandImportCard } from "../brand-import-card";
import { ContextualSaveBar, ReadOnlyNote, SettingsCard } from "../kit";
import { BrandingHealthCard, ColorControl, controlOf, FindingList, toWire } from "./controls";
import { ColourGuard } from "../branding-studio/colour-guard";
import { PreviewPane } from "./preview-pane";
import { PreviewWall } from "../branding-studio/preview-wall";
import { useSampleWords } from "./sample-words";

/*
 * Settings → Branding as a two-pane brand editor (spec 043, requirement 7; backlog V9 / M12).
 * Left: the controls in groups (logo, tab icon, colours, shape and typeface, light / dark mode),
 * each finding beside the control that caused it. Right: the live preview of the UNSAVED draft,
 * kept in view while the controls scroll. The settings pages scroll with the document (the app
 * layout is in "page" scroll mode, the sticky settings nav relies on the same), so
 * `position: sticky` below the 3.5rem header works with no scroll container of its own.
 * Below 1180px (the settings nav takes 288px of that) the preview is a collapsible section on top.
 */

/** The viewport width from which the preview sits beside the controls. */
const TWO_PANE = "(min-width: 1180px)";

export function BrandingEditor({ saved, canEdit }: { saved: TenantThemeInput; canEdit: boolean }) {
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
  const [confirmSave, setConfirmSave] = useState(false);
  const words = useSampleWords();
  const twoPane = useMediaQuery(TWO_PANE);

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

  // A brand save reaches every member's screen, so it asks first (`confirmSave`), and the
  // success toast offers Undo: the server's save is idempotent, so putting the previous theme
  // back (or none, when the academy had no brand) is one more save.
  const hadBrand = JSON.stringify(saved) !== JSON.stringify(EMPTY_TENANT_THEME);
  const undo = () =>
    save.mutate(
      { theme: hadBrand ? toWire(saved) : null },
      {
        onSuccess: () => notify.success(t("console.brand.r128.save.undone")),
        onError: () => notify.danger(t("theming.branding.saveFailed")),
      },
    );
  const doSave = () =>
    save.mutateAsync({ theme: toWire(draft) }).then(
      () => {
        notify.success(t("theming.branding.saved"), {
          undo: { label: t("console.brand.r128.save.undoA11y"), onUndo: undo },
        });
        track("branding_saved", {
          has_logo_dark: !!draft.logo.dark,
          radius: draft.radius,
          font: draft.fontId ?? "baseline",
          mode_locked: !draft.allowUserMode,
          findings: output.findings.length,
        });
      },
      (e: unknown) => {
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

  const preview = <PreviewPane academyName={tenant?.name ?? ""} output={output} />;
  return (
    <div className="space-y-5">
      {!canEdit ? <ReadOnlyNote>{t("theming.branding.readOnly")}</ReadOnlyNote> : null}

      <div
        className={
          twoPane
            ? "grid grid-cols-[minmax(0,1fr)_minmax(340px,420px)] items-start gap-6"
            : "space-y-5"
        }
      >
        {twoPane ? null : (
          // Narrow: the preview stays reachable on top, open by default, and folds away.
          <Disclosure defaultExpanded>
            <Disclosure.Heading>
              <Button slot="trigger" variant="secondary">
                {t("theming.branding.preview.title")}
                <Disclosure.Indicator>
                  <ChevronDown aria-hidden className="size-4" />
                </Disclosure.Indicator>
              </Button>
            </Disclosure.Heading>
            <Disclosure.Content>
              <Disclosure.Body className="pt-3">{preview}</Disclosure.Body>
            </Disclosure.Content>
          </Disclosure>
        )}
        <div className="min-w-0 space-y-5">
          <BrandingHealthCard findingCodes={output.findings.map((f) => f.code)} logo={draft.logo} />

          {/* Plan ai-full-scope §11: read the brand from the academy's website (flag off: hidden). */}
          <BrandImportCard canEdit={canEdit} current={toWire(saved)} />

          <SettingsCard
            helper={t("theming.branding.logo.helper")}
            title={t("theming.branding.logo.title")}
          >
            {/* Driven by the saved ids: an upload from onboarding shows here, with Replace / Remove. */}
            <BrandLogoSlots
              allowAddress
              heading={null}
              hint={t("theming.branding.logo.accepts")}
              invalid={at("logo").length > 0}
              isDisabled={!canEdit}
              notes={
                output.logo.darkDerived ? { dark: t("theming.branding.logo.derived") } : undefined
              }
              value={draft.logo}
              onChange={(logo) => set({ logo })}
            />
            <FindingList findings={at("logo")} />
          </SettingsCard>

          <SettingsCard
            helper={t("theming.branding.favicon.helper")}
            title={t("theming.branding.favicon.title")}
          >
            <BrandIconSlot
              allowAddress
              hint={t("theming.branding.favicon.hint")}
              invalid={at("favicon").length > 0}
              isDisabled={!canEdit}
              value={draft.favicon}
              onChange={(favicon) => set({ favicon })}
            />
            <FindingList findings={at("favicon")} />
          </SettingsCard>

          <SettingsCard
            helper={t("theming.branding.colours.helper")}
            title={t("theming.branding.colours.title")}
          >
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <ColorControl
                  description={t("theming.branding.primary.description")}
                  emptyLabel={t("theming.branding.default")}
                  findings={at("primary")}
                  isDisabled={!canEdit}
                  label={t("theming.branding.primary")}
                  value={draft.primary}
                  onChange={(primary) => set({ primary })}
                />
                <ColourGuard
                  isDisabled={!canEdit}
                  label={t("theming.branding.primary")}
                  value={draft.primary}
                  onUse={(primary) => set({ primary })}
                />
              </div>
              <div className="space-y-2">
                <ColorControl
                  description={t("theming.branding.accent.description")}
                  emptyLabel={t("theming.branding.derived")}
                  findings={at("accent")}
                  isDisabled={!canEdit}
                  label={t("theming.branding.accent")}
                  value={draft.accent}
                  onChange={(accent) => set({ accent })}
                />
                <ColourGuard
                  isDisabled={!canEdit}
                  label={t("theming.branding.accent")}
                  value={draft.accent}
                  onUse={(accent) => set({ accent })}
                />
              </div>
            </div>
            <BrandStatusNote colours={[draft.primary, draft.accent]} />
          </SettingsCard>

          <SettingsCard title={t("theming.branding.shape.title")}>
            <div className="space-y-5">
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
              <FindingList
                findings={output.findings.filter((f) => f.code.startsWith("CONTRAST_"))}
              />
            ) : (
              <p className="type-small text-muted">{t("theming.findings.none")}</p>
            )}
          </SettingsCard>
        </div>
        {twoPane ? (
          // Sticky under the 3.5rem header while the controls scroll; scrolls itself when taller.
          <Card className="sticky top-[4.5rem] max-h-[calc(100dvh-5.5rem)] overflow-y-auto p-4">
            {preview}
          </Card>
        ) : null}
      </div>

      <PreviewWall
        academyName={tenant?.name || t("console.onb.branding.yourAcademy")}
        output={output}
        words={words}
      />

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
      <ConfirmDialog
        isOpen={confirmSave}
        spec={{
          title: t("console.brand.r128.save.title"),
          body: t("console.brand.r128.save.body"),
          confirmLabel: t("console.brand.r128.save.confirm"),
        }}
        onConfirm={doSave}
        onOpenChange={setConfirmSave}
      />
      <ContextualSaveBar
        dirty={dirty && canEdit}
        saving={save.isPending}
        onDiscard={() => setDraft(saved)}
        onSave={() => setConfirmSave(true)}
      />
    </div>
  );
}
