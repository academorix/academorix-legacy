import { useTrack } from "@academorix/analytics/react";
import { useSaveTenantTheme } from "@academorix/api/react";
import {
  EMPTY_TENANT_THEME,
  missingScripts,
  previewTheme,
  type ModePreference,
  type TenantThemeInput,
} from "@academorix/theming";
import { useTenant } from "@academorix/tenancy";
import { Button, Card, Description, Disclosure, Label, Switch } from "@heroui/react";
import { BrandStatusNote, ChoiceCards, ModePreview } from "@/components/platform";
import { BrandIconSlot } from "@/components/platform/brand-logo-slots";
import { notify } from "@/components/platform/notify";
import { ChevronDown } from "@gravity-ui/icons";
import { useContext, useDeferredValue, useMemo, useState, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { THEME_DEFS } from "@/lib/theme-defs";

import { ConfirmDialog, useMediaQuery } from "../../crud";
import { PageTabs } from "../../layout/page-tabs";
import { useUrlView } from "../../layout/view-segment";
import { EnumCombobox } from "../../pickers";
import { BrandImportCard } from "../brand-import-card";
import { ContextualSaveBar, ReadOnlyNote, SettingsCard } from "../kit";
import { SettingsHeaderHostContext } from "../settings-page-header";
import { CrestCard } from "../branding-studio/crest-card";
import { LiveSampleRail } from "../branding-studio/live-sample";
import { PreviewWall } from "../branding-studio/preview-wall";
import { ReadableCard, RoleReadable } from "../branding-studio/readable-card";
import {
  STARTS_IN,
  STUDIO_TABS,
  changedFields,
  saveFailure,
  type ServerFinding,
  type StudioTab,
} from "../branding-studio/studio-model";
import { BrandingHealthCard, ColorControl, controlOf, FindingList, toWire } from "./controls";

/*
 * Settings → Branding as the Branding studio (spec 043, requirement 7; ACA-2644, boards BrandStudio
 * and BrandPreview). Three tabs, each with its own address (`?tab=`): "Crest and colours" (the form on
 * the left in the board's order: start from your website, crest, colours, readable everywhere, light
 * and dark; the sticky "Live sample" rail on the right), "Preview" (the preview wall across six
 * surfaces) and "Web address and email" (the tab icon, the address, the email sender and the other
 * cards the page hands in). One draft for all three: the sample, the wall and the save bar read the
 * same UNSAVED input, and Save sends it with an idempotency key through `useSaveTenantTheme`.
 * Below 1180 px the rail becomes a collapsible section above the form (ui.md "Editors with a live
 * result").
 */

/** The viewport width from which the rail sits beside the form. */
const TWO_PANE = "(min-width: 1180px)";

export function BrandingEditor({
  saved,
  canEdit,
  addressTab,
}: {
  saved: TenantThemeInput;
  canEdit: boolean;
  /** The "Web address and email" tab's own cards (they save themselves). */
  addressTab?: ReactNode;
}) {
  const { t } = useI18n();
  const { resolvedTheme } = useTheme();
  const { tenant } = useTenant();
  const track = useTrack();
  const save = useSaveTenantTheme();
  const [draft, setDraft] = useState<TenantThemeInput>(saved);
  const [serverFindings, setServerFindings] = useState<ServerFinding[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);
  const [tab, setTab] = useUrlView<StudioTab>("tab", STUDIO_TABS, "look");
  const twoPane = useMediaQuery(TWO_PANE);
  // In the settings window the body scrolls, so the rail sticks to its top; on a page, under the header.
  const inWindow = useContext(SettingsHeaderHostContext) !== null;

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
  const changed = changedFields(saved, draft);
  const dirty = changed.length > 0;
  const set = (patch: Partial<TenantThemeInput>) => {
    setServerFindings([]);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const findings = [
    ...serverFindings,
    // A status colour moving away from the brand is information, shown once as <BrandStatusNote>.
    ...output.findings.filter(
      (f) =>
        // Contrast is read in "Readable everywhere", in light and dark at once.
        f.code !== "BRAND_TENANT_STATUS_SHIFTED" && !f.code.startsWith("CONTRAST_"),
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
        const failure = saveFailure(e);
        // 7.5: the draft is kept; the server's findings show at their controls.
        if (failure.kind === "fields") setServerFindings(failure.findings);
        notify.danger(
          failure.kind === "aborted"
            ? t("console.error.aborted")
            : failure.kind === "failed" && failure.message
              ? failure.message
              : t("theming.branding.saveFailed"),
        );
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

  const academyName = tenant?.name || t("console.onb.branding.yourAcademy");
  const rail = (
    <LiveSampleRail
      academyName={academyName}
      canEdit={canEdit}
      dirty={dirty}
      output={output}
      onOpenWall={() => setTab("preview")}
      onReset={() => setConfirmReset(true)}
    />
  );

  const form = (
    <div className="min-w-0 space-y-4">
      {!canEdit ? <ReadOnlyNote>{t("theming.branding.readOnly")}</ReadOnlyNote> : null}

      {/* Plan ai-full-scope §11: read the brand from the academy's website into the draft. */}
      <BrandImportCard
        canEdit={canEdit}
        saved={saved}
        onApply={({ logoLight, ...rest }) =>
          set({
            ...rest,
            ...(logoLight !== undefined ? { logo: { ...draft.logo, light: logoLight } } : {}),
          })
        }
      />

      <CrestCard
        invalid={at("logo").length > 0}
        isDisabled={!canEdit}
        saved={saved.logo}
        value={draft.logo}
        onChange={(logo) => set({ logo })}
      />
      <FindingList findings={at("logo")} />

      <SettingsCard
        action={
          canEdit ? (
            <Button
              isDisabled={draft.primary === null && draft.accent === null}
              size="sm"
              variant="ghost"
              onPress={() => set({ primary: null, accent: null })}
            >
              {t("console.brand.studio.colours.useAcademorix")}
            </Button>
          ) : null
        }
        title={t("theming.branding.colours.title")}
      >
        {/* Colour roles (CTO 28 Nov): each colour says where it shows and how it reads there. */}
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <ColorControl
              description={t("console.brand.studio.colours.main.description")}
              emptyLabel={t("theming.branding.default")}
              findings={at("primary")}
              isDisabled={!canEdit}
              label={t("console.brand.studio.colours.main")}
              value={draft.primary}
              onChange={(primary) => set({ primary })}
            />
            <RoleReadable input={draft} role="main" />
          </div>
          <div className="space-y-2">
            <ColorControl
              description={t("console.brand.studio.colours.accent.description")}
              emptyLabel={t("theming.branding.derived")}
              findings={at("accent")}
              isDisabled={!canEdit}
              label={t("console.brand.studio.colours.accent")}
              value={draft.accent}
              onChange={(accent) => set({ accent })}
            />
            <RoleReadable input={draft} role="accent" />
          </div>
        </div>
        <BrandStatusNote colours={[draft.primary, draft.accent]} />
      </SettingsCard>

      <ReadableCard input={draft} />

      <SettingsCard title={t("theming.branding.mode.title")}>
        <div className="space-y-4">
          <div className="space-y-2">
            <div>
              <p className="type-small font-semibold">{t("console.brand.studio.startsIn")}</p>
              <p className="type-small text-muted">
                {t("console.brand.studio.startsIn.description")}
              </p>
            </div>
            <ChoiceCards<ModePreference>
              ariaLabel={t("console.brand.studio.startsIn")}
              className="max-sm:grid-cols-1"
              isDisabled={!canEdit}
              options={STARTS_IN.map((m) => ({
                id: m,
                label: t(`theming.mode.${m}`),
                description: t(`console.brand.studio.startsIn.${m}`),
                preview: <ModePreview mode={m} />,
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
              <Label>{t("console.brand.studio.chooseOwn")}</Label>
              <Description>{t("console.brand.studio.chooseOwn.description")}</Description>
            </Switch.Content>
          </Switch>
        </div>
      </SettingsCard>

      <SettingsCard title={t("theming.branding.shape.title")}>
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
      </SettingsCard>
    </div>
  );

  return (
    <div className="space-y-4">
      <PageTabs<StudioTab>
        ariaLabel={t("console.brand.studio.tabs")}
        param={false}
        tabs={[
          { id: "look", label: t("console.brand.studio.tab.look") },
          { id: "preview", label: t("console.brand.studio.tab.preview") },
          { id: "address", label: t("console.brand.studio.tab.address") },
        ]}
        value={tab}
        onChange={setTab}
      >
        <PageTabs.Panel className="pt-4" id="look">
          {twoPane ? (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(17.5rem,20rem)] items-start gap-5">
              {form}
              {/* Sticky while the form scrolls; scrolls itself when taller than the window. */}
              <aside
                className={
                  inWindow
                    ? "sticky top-0 max-h-[calc(100dvh-9rem)] overflow-y-auto"
                    : "sticky top-[4.5rem] max-h-[calc(100dvh-5.5rem)] overflow-y-auto"
                }
              >
                {rail}
              </aside>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Narrow: the rail stays reachable on top, open by default, and folds away. */}
              <Disclosure defaultExpanded>
                <Disclosure.Heading>
                  <Button slot="trigger" variant="secondary">
                    {t("console.brand.studio.sample.title")}
                    <Disclosure.Indicator>
                      <ChevronDown aria-hidden className="size-4" />
                    </Disclosure.Indicator>
                  </Button>
                </Disclosure.Heading>
                <Disclosure.Content>
                  <Disclosure.Body className="pt-3">
                    <Card className="p-4">{rail}</Card>
                  </Disclosure.Body>
                </Disclosure.Content>
              </Disclosure>
              {form}
            </div>
          )}
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="preview">
          <PreviewWall
            academyName={academyName}
            dirty={dirty}
            output={output}
            onBack={() => setTab("look")}
          />
        </PageTabs.Panel>
        <PageTabs.Panel className="pt-4" id="address">
          <div className="max-w-[1024px] space-y-4">
            <BrandingHealthCard
              findingCodes={output.findings.map((f) => f.code)}
              logo={draft.logo}
            />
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
            {addressTab}
          </div>
        </PageTabs.Panel>
      </PageTabs>

      <ConfirmDialog
        isOpen={confirmReset}
        spec={{
          title: t("theming.branding.reset.title"),
          body: t("theming.branding.reset.body"),
          confirmLabel: t("theming.branding.reset.confirm"),
          tone: "danger",
        }}
        onConfirm={() =>
          save.mutateAsync({ theme: null }).then(
            () => {
              setDraft(EMPTY_TENANT_THEME);
              notify.success(t("theming.branding.saved"));
            },
            (e: unknown) => {
              const failure = saveFailure(e);
              notify.danger(
                failure.kind === "aborted"
                  ? t("console.error.aborted")
                  : t("theming.branding.saveFailed"),
              );
            },
          )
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
        count={changed.length}
        dirty={dirty && canEdit}
        saving={save.isPending}
        onDiscard={() => {
          setServerFindings([]);
          setDraft(saved);
        }}
        onSave={() => setConfirmSave(true)}
      />
    </div>
  );
}
