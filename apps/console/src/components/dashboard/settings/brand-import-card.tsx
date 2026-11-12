import {
  isApiError,
  newIdempotencyKey,
  type BrandImportProposalWire,
  type TenantThemeInputWire,
} from "@academorix/api";
import {
  useBrandImportPreview,
  useFileUpload,
  useFlag,
  useSaveTenantTheme,
} from "@academorix/api/react";
import { Button, Checkbox, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import {
  brandImportChoices,
  brandImportPatch,
  cleanWebsite,
  type BrandImportField,
} from "@/lib/brand-import";
import { useI18n } from "@/lib/i18n";
import { THEME_DEFS } from "@/lib/theme-defs";

import { SettingsCard } from "./kit";

/*
 * "Import from your website" on Settings → Branding (plan ai-full-scope §11, phases plan item 12;
 * flag `branding.import.contextDev`, off everywhere — off, the card is not shown). The academy's
 * public website is read as a PROPOSAL (`useBrandImportPreview`; nothing saved); the person ticks
 * what to keep and presses Save: a kept logo is first copied into the academy's own files (the
 * provider's address is never stored), then the theme is saved with `useSaveTenantTheme`. Not an
 * AI feature (a brand lookup), so it carries no AI mark. Every choice has words; colours are
 * shown with their hex value, never colour alone.
 */

const FIELDS: readonly BrandImportField[] = ["logo", "primary", "accent", "font"];

export function BrandImportCard({
  current,
  canEdit,
}: {
  /** The saved theme the kept fields are applied to. */
  current: TenantThemeInputWire;
  canEdit: boolean;
}) {
  const { t } = useI18n();
  const on = useFlag("branding.import.contextDev");
  const preview = useBrandImportPreview();
  const save = useSaveTenantTheme();
  const files = useFileUpload({ purpose: "brand_logo" });
  const [website, setWebsite] = useState("");
  const [proposal, setProposal] = useState<BrandImportProposalWire | null>(null);
  const [keep, setKeep] = useState<Set<BrandImportField>>(new Set(FIELDS));
  const [saving, setSaving] = useState(false);
  if (!on || !canEdit) return null;

  const choices = proposal ? brandImportChoices(proposal, THEME_DEFS.fonts.list) : null;
  const offered = choices
    ? FIELDS.filter((f) => (f === "font" ? choices.fontId : choices[f]) !== null)
    : [];

  const read = () => {
    const w = cleanWebsite(website);
    if (!w) return;
    preview.mutate(
      { website: w, idempotencyKey: newIdempotencyKey() },
      {
        onSuccess: (p) => {
          setProposal(p);
          setKeep(new Set(FIELDS));
        },
        onError: (e) =>
          notify.danger(
            isApiError(e, "not_found") ? t("console.branding.import.unavailable") : e.message,
          ),
      },
    );
  };

  /** Copy the provider's logo into the academy's own files; null when it can't be fetched. */
  const copyLogo = async (url: string): Promise<string | null> => {
    try {
      const res = await fetch(url, { mode: "cors", credentials: "omit" });
      if (!res.ok) return null;
      const blob = await res.blob();
      const ext = blob.type.split("/")[1]?.replace("svg+xml", "svg") ?? "png";
      const file = Object.assign(blob, { name: `website-logo.${ext}` });
      return (await files.upload(file)).id;
    } catch {
      return null;
    }
  };

  const apply = async () => {
    if (!choices) return;
    setSaving(true);
    try {
      const logoFileId = keep.has("logo") && choices.logo ? await copyLogo(choices.logo) : null;
      if (keep.has("logo") && choices.logo && !logoFileId)
        notify.warning(t("console.branding.import.logoNotCopied"));
      const p = brandImportPatch(choices, keep, logoFileId);
      await save.mutateAsync({
        theme: {
          ...current,
          ...(p.logoLight ? { logo: { ...current.logo, light: p.logoLight } } : {}),
          ...(p.primary ? { primary: p.primary } : {}),
          ...(p.accent ? { accent: p.accent } : {}),
          ...(p.fontId ? { fontId: p.fontId } : {}),
        },
      });
      notify.success(t("console.branding.import.saved"));
      setProposal(null);
    } catch (e) {
      notify.danger(e instanceof Error ? e.message : t("theming.branding.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const valueOf = (f: BrandImportField): string =>
    !choices
      ? ""
      : f === "font"
        ? (THEME_DEFS.fonts.list.find((x) => x.id === choices.fontId)?.label ?? "")
        : f === "logo"
          ? (proposal?.domain ?? "")
          : (choices[f] ?? "");

  return (
    <SettingsCard
      helper={t("console.branding.import.helper")}
      title={t("console.branding.import.title")}
    >
      <div className="flex flex-wrap items-end gap-3">
        <TextField className="min-w-60 flex-1" name="website" value={website} onChange={setWebsite}>
          <Label>{t("console.branding.import.website")}</Label>
          <Input dir="ltr" inputMode="url" placeholder={t("console.branding.import.placeholder")} />
        </TextField>
        <Button
          isDisabled={!cleanWebsite(website)}
          isPending={preview.isPending}
          variant="secondary"
          onPress={read}
        >
          {t("console.branding.import.read")}
        </Button>
      </div>
      {proposal && choices ? (
        <div aria-live="polite" className="mt-4 space-y-3" data-testid="brand-import-proposal">
          <p className="text-sm">
            {t("console.branding.import.found", { name: proposal.name ?? proposal.domain })}
          </p>
          {offered.length ? (
            <ul className="space-y-2">
              {offered.map((f) => (
                <li key={f} className="flex items-center gap-3">
                  <Checkbox
                    isSelected={keep.has(f)}
                    onChange={(v: boolean) =>
                      setKeep((k) => {
                        const n = new Set(k);
                        if (v) n.add(f);
                        else n.delete(f);
                        return n;
                      })
                    }
                  >
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <span className="type-small">{t(`console.branding.import.field.${f}`)}</span>
                    </Checkbox.Content>
                  </Checkbox>
                  {f === "primary" || f === "accent" ? (
                    <span
                      aria-hidden
                      className="size-4 rounded-sm border border-separator"
                      style={{ background: valueOf(f) }}
                    />
                  ) : null}
                  <code className="text-xs text-muted" dir="ltr">
                    {valueOf(f)}
                  </code>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">{t("console.branding.import.nothing")}</p>
          )}
          <div className="flex gap-2">
            <Button
              isDisabled={!offered.some((f) => keep.has(f))}
              isPending={saving}
              variant="primary"
              onPress={() => void apply()}
            >
              {t("console.branding.import.save")}
            </Button>
            <Button variant="ghost" onPress={() => setProposal(null)}>
              {t("console.branding.import.discard")}
            </Button>
          </div>
        </div>
      ) : null}
    </SettingsCard>
  );
}
