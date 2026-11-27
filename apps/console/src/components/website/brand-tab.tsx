import type { TenantThemeInput } from "@academorix/theming";
import { useTenant } from "@academorix/tenancy";
import { useMe, useSiteEditorV2 } from "@academorix/api/react";
import { CircleCheck, Lock, TriangleExclamation } from "@gravity-ui/icons";
import { Button, ColorSwatch, Description, Input, Label, Spinner, TextField } from "@heroui/react";
import { useEffect, useId, useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import {
  ColorControl,
  controlOf,
  FindingList,
} from "@/components/dashboard/settings/branding-editor/controls";
import { ErrorNote } from "@/components/dashboard/ui";
import { notify, Notice, StatusChip } from "@/components/platform";
import { BrandIconSlot, BrandLogoSlots } from "@/components/platform/brand-logo-slots";
import { useI18n, useT } from "@/lib/i18n";

import { useBrandDraft, type BrandDraft } from "./brand-draft";
import { brandChanges, brandSettled } from "./brand-model";
import { FieldGroup } from "./fields";
import { useStagedTheme } from "./samples";
import type { BrandTabProps } from "./slot-types";

/*
 * The Website editor's Brand tab (plan sites-builder-2026-11-12 §3, §7.2; canvas OptionA): logo
 * for light and dark, the icon, the brand and second colour with the contrast check — the same
 * controls as Settings → Branding, editing the STAGED brand that goes live with the website's
 * Publish. Read-only with "Only the owner and admins can change the brand" when the server says
 * this person can't (`canEdit`). The academy's name is shown, never edited here.
 */

export function BrandTab(_: BrandTabProps) {
  const t = useT();
  const b = useBrandDraft();
  const { tenant } = useTenant();
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  if (!b) return null;
  if (!b.ready)
    return b.error ? (
      <ErrorNote error={b.error} onRetry={b.retry} />
    ) : (
      <div className="flex justify-center py-6">
        <Spinner aria-label={t("console.website.brand.loading")} />
      </div>
    );

  return (
    <div className="grid gap-4" data-testid="website-brand-tab">
      {/* Read only: the reason comes first (canvas EditorDesign, "Brand tab, read only"). */}
      {b.canEdit ? (
        <Notice kind="info">{t("console.website.brand.note")}</Notice>
      ) : (
        <Notice icon={Lock} kind="info">
          {t("console.website.brand.readOnly")}
        </Notice>
      )}
      <BrandTrouble b={b} />
      {b.status === "conflict" ? (
        <Notice kind="warning">{t("console.website.brand.conflict")}</Notice>
      ) : null}

      <TextField isReadOnly value={tenant?.name ?? ""}>
        <Label>{t("console.website.brand.name")}</Label>
        <Input />
        <Description>{t("console.website.brand.nameHelp")}</Description>
      </TextField>

      {b.canEdit ? <BrandControls b={b} /> : <BrandSummary b={b} />}

      {b.canEdit ? <SaveWords status={b.status} /> : <SignedInAs />}
      {b.canEdit && b.staged ? (
        <Button
          className="justify-self-start"
          size="sm"
          variant="tertiary"
          onPress={() => setConfirmDiscard(true)}
        >
          {t("console.website.brand.discard")}
        </Button>
      ) : null}

      <ConfirmDialog
        isOpen={confirmDiscard}
        spec={{
          title: t("console.website.brand.discardTitle"),
          body: t("console.website.brand.discardBody"),
          confirmLabel: t("console.website.brand.discard"),
          tone: "danger",
        }}
        onConfirm={() => b.discard()}
        onOpenChange={setConfirmDiscard}
      />
    </div>
  );
}

/**
 * The staged brand can't be applied: it is stale (the brand changed elsewhere since it was
 * staged) or the last Publish reported a brand error. Says so plainly and offers the two ways
 * out: discard the staged copy, or stage again from the brand as it is now. Shown in the Brand
 * tab and in the Publish dialog; nothing for someone who can't change the brand.
 */
export function BrandTrouble({ b }: { b: BrandDraft }) {
  const t = useT();
  const [busy, setBusy] = useState<"discard" | "restage" | null>(null);
  if (!b.canEdit || !b.staged || !(b.stale || b.publishError)) return null;
  const run = async (which: "discard" | "restage") => {
    setBusy(which);
    try {
      await (which === "discard" ? b.discard() : b.restage());
    } catch (e) {
      notify.apiError(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Notice
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            isDisabled={busy !== null}
            isPending={busy === "discard"}
            size="sm"
            variant="secondary"
            onPress={() => void run("discard")}
          >
            {t("console.website.brand.discardStaged")}
          </Button>
          <Button
            isDisabled={busy !== null}
            isPending={busy === "restage"}
            size="sm"
            variant="secondary"
            onPress={() => void run("restage")}
          >
            {t("console.website.brand.restage")}
          </Button>
        </div>
      }
      kind="warning"
    >
      <span data-testid="brand-trouble">
        {b.stale ? t("console.website.brand.stale") : t("console.website.brand.publishFailed")}
        {!b.stale && b.publishError ? (
          <>
            {" "}
            <span className="text-muted">
              {t("console.website.brand.publishFailedDetail", { error: b.publishError })}
            </span>
          </>
        ) : null}
      </span>
    </Notice>
  );
}

/** Logo pair, icon, the two colours; each finding beside the control that caused it. */
function BrandControls({ b }: { b: BrandDraft }) {
  const t = useT();
  const { output, mode } = useStagedTheme();
  const findings = output
    ? output.findings.filter(
        (f) =>
          f.code !== "BRAND_TENANT_STATUS_SHIFTED" &&
          (f.code !== "CONTRAST_ADJUSTED" || f.mode === mode),
      )
    : [];
  const at = (c: ReturnType<typeof controlOf>) => findings.filter((f) => controlOf(f) === c);
  const set = (patch: Partial<TenantThemeInput>) => b.set(patch);
  const v = b.value;
  const off = !b.canEdit;
  const contrast = findings.filter((f) => f.code.startsWith("CONTRAST_"));
  return (
    <>
      <FieldGroup title={t("theming.branding.logo.title")}>
        <BrandLogoSlots
          allowAddress
          heading={null}
          stacked
          hint={t("theming.branding.logo.accepts")}
          invalid={at("logo").length > 0}
          isDisabled={off}
          notes={
            output?.logo.darkDerived ? { dark: t("theming.branding.logo.derived") } : undefined
          }
          value={v.logo}
          onChange={(logo) => set({ logo })}
        />
        <FindingList findings={at("logo")} />
      </FieldGroup>
      <FieldGroup title={t("console.website.brand.icon")}>
        <BrandIconSlot
          allowAddress
          hint={t("theming.branding.favicon.hint")}
          invalid={at("favicon").length > 0}
          isDisabled={off}
          value={v.favicon}
          onChange={(favicon) => set({ favicon })}
        />
        <FindingList findings={at("favicon")} />
      </FieldGroup>
      <FieldGroup title={t("theming.branding.colours.title")}>
        <ColorControl
          description={t("theming.branding.primary.description")}
          emptyLabel={t("theming.branding.default")}
          findings={at("primary")}
          isDisabled={off}
          label={t("console.website.brand.primary")}
          value={v.primary}
          onChange={(primary) => set({ primary })}
        />
        <ColorControl
          description={t("theming.branding.accent.description")}
          emptyLabel={t("theming.branding.derived")}
          findings={at("accent")}
          isDisabled={off}
          label={t("console.website.brand.accent")}
          value={v.accent}
          onChange={(accent) => set({ accent })}
        />
        {/* The contrast check, in words: what was adjusted or can't be read, per mode. */}
        <div>
          <p className="type-small font-semibold!">{t("theming.findings.title")}</p>
          {contrast.length ? (
            <FindingList findings={contrast} />
          ) : (
            <p className="type-small text-muted">{t("theming.findings.none")}</p>
          )}
        </div>
      </FieldGroup>
    </>
  );
}

/**
 * The brand for someone who can't change it (canvas EditorDesign, "Brand tab, read only"): the
 * logos, and each colour as a swatch with its value and what the contrast check did to it.
 */
function BrandSummary({ b }: { b: BrandDraft }) {
  const t = useT();
  const { output, mode } = useStagedTheme();
  const adjusted = (c: "primary" | "accent") =>
    !!output?.findings.some(
      (f) => f.code === "CONTRAST_ADJUSTED" && f.mode === mode && controlOf(f) === c,
    );
  const v = b.value;
  return (
    <>
      <FieldGroup title={t("theming.branding.logo.title")}>
        <BrandLogoSlots isDisabled heading={null} value={v.logo} onChange={() => undefined} />
      </FieldGroup>
      <FieldGroup title={t("theming.branding.colours.title")}>
        {(["primary", "accent"] as const).map((c) => {
          const value = v[c];
          return (
            <div key={c} className="grid gap-1.5">
              <span className="type-small font-medium!">
                {c === "primary"
                  ? t("console.website.brand.primary")
                  : t("console.website.brand.accent")}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {value ? <ColorSwatch color={value} size="md" /> : null}
                <span className="type-small min-w-0 flex-1 font-mono! uppercase" dir="ltr">
                  {value
                    ? value.replace(/^#/, "")
                    : c === "primary"
                      ? t("theming.branding.default")
                      : t("theming.branding.derived")}
                </span>
                {value ? (
                  adjusted(c) ? (
                    <StatusChip
                      icon={TriangleExclamation}
                      label={t("console.website.brand.darkened")}
                      tone="warning"
                    />
                  ) : (
                    <StatusChip
                      icon={CircleCheck}
                      label={t("console.website.brand.readable")}
                      tone="success"
                    />
                  )
                ) : null}
              </span>
            </div>
          );
        })}
      </FieldGroup>
    </>
  );
}

/** Who is looking, so they know why it is read only and whom to ask. */
function SignedInAs() {
  const t = useT();
  const { locale } = useI18n();
  const me = useMe().data;
  // The editor's own read (cached): up to three people who can publish the brand, by name.
  const publishers = useSiteEditorV2().data?.brandPublishers ?? [];
  if (!me) return null;
  const name = me.user.preferredName || `${me.user.firstName} ${me.user.lastName}`.trim();
  const names = publishers.length
    ? new Intl.ListFormat(locale, { style: "long", type: "disjunction" }).format(publishers)
    : null;
  return (
    <p className="type-caption text-muted">
      {names
        ? t("console.website.brand.signedInAsAsk", { name, names })
        : t("console.website.brand.signedInAs", { name })}
    </p>
  );
}

/** Where the staged brand's autosave is, in words (never colour alone). */
function SaveWords({ status }: { status: BrandDraft["status"] }) {
  const t = useT();
  if (status === "idle" || status === "conflict") return null;
  return (
    <p className="type-small text-muted" role="status">
      {t.dynamic(`console.website.brand.save.${status}`, status)}
    </p>
  );
}

/**
 * The Publish dialog's brand block: the parts of the brand this Publish applies, listed apart
 * under "Applies to the app, emails and invoices". Nothing for someone who can't change the
 * brand (the server skips the brand for them) or when nothing is staged. Opening the dialog
 * stages a waiting edit first, so the dialog lists what Publish will apply.
 */
export function PublishBrandSummary() {
  const t = useT();
  const b = useBrandDraft();
  const id = useId();
  const flush = b?.flush;
  useEffect(() => flush?.(), [flush]);
  if (!b || !b.canEdit || !b.staged) return null;
  const parts = brandChanges(b.published, b.staged);
  if (b.stale || b.publishError) return <BrandTrouble b={b} />;
  if (!parts.length) return null;
  return (
    <section
      aria-labelledby={id}
      className="grid gap-1 rounded-surface border border-separator p-3"
      data-testid="publish-brand-summary"
    >
      <h3 className="type-small font-semibold!" id={id}>
        {t("console.website.brand.publish.title")}
      </h3>
      <p className="type-small">
        {parts.map((p) => t.dynamic(`console.website.brand.part.${p}`, p)).join(", ")}
      </p>
      {!brandSettled(b.status) ? (
        <p className="type-small text-muted" role="status">
          {t("console.website.brand.publish.saving")}
        </p>
      ) : null}
    </section>
  );
}
