import type { OversightSession } from "@academorix/oversight-api";
import {
  Code,
  CreditCard,
  Gear,
  Key,
  Layers,
  ListCheck,
  Magnifier,
  MapPin,
  Palette,
  Persons,
  PlugConnection,
  ShieldCheck,
  ShieldKeyhole,
  Smartphone,
} from "@gravity-ui/icons";
import { Input, Label, ListBox, TextField } from "@heroui/react";
import {
  lazy,
  Suspense,
  useCallback,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";

import { Loading } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { OverlaySheet, usePhone } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { useI18n, type AppKey } from "@/components/i18n/i18n";
import {
  settingsSectionsFor,
  useSettingsWindow,
  type SettingsSection,
  type SettingsSheetName,
} from "@/functions/settings-window.function";

import { SettingsStackProvider } from "./parts";

/*
 * The Settings window (apps/academorix/help/src/internal/standards/ui.md "Settings, split in two"; design canvas, board
 * SettingsNav): one window over the page, opened from the account menu and the foot of the
 * rail, never a section of the rail. Its navigation lists the sections the server lets the
 * official open; a section's form or record stacks on the window and shares its scrim.
 */

const OfficialsSection = lazy(async () => ({
  default: (await import("@/screens/settings-officials")).OfficialsSection,
}));
const ApprovalsSection = lazy(async () => ({
  default: (await import("@/screens/settings-approvals")).ApprovalsSection,
}));
const SignInSection = lazy(async () => ({
  default: (await import("@/screens/settings-sign-in")).SignInSection,
}));
const BrandSection = lazy(async () => ({
  default: (await import("@/screens/settings-brand")).BrandSection,
}));
const ConnectionsSection = lazy(async () => ({
  default: (await import("@/screens/settings-connections")).ConnectionsSection,
}));
const BoundariesSection = lazy(async () => ({
  default: (await import("@/screens/settings-boundaries")).BoundariesSection,
}));
const ApiKeysSection = lazy(async () => ({
  default: (await import("@/screens/settings-api-keys")).ApiKeysSection,
}));
const VisitRulesSection = lazy(async () => ({
  default: (await import("@/screens/settings-visit-rules")).VisitRulesSection,
}));
const SecuritySection = lazy(async () => ({
  default: (await import("@/screens/settings-security")).SecuritySection,
}));
const AuditSection = lazy(async () => ({
  default: (await import("@/screens/settings-audit")).AuditSection,
}));
const AddChainRoute = lazy(async () => ({
  default: (await import("@/screens/settings-approvals")).AddChainRoute,
}));
const AddConnectionRoute = lazy(async () => ({
  default: (await import("@/screens/settings-connections")).AddConnectionRoute,
}));
const DevicesSection = lazy(async () => ({
  default: (await import("@/screens/settings-devices")).DevicesSection,
}));
const PlanSection = lazy(async () => ({
  default: (await import("@/screens/settings-plan")).PlanSection,
}));

/** The forms that have their own name in the address, by name. */
function NamedSheet({ name }: { name: SettingsSheetName }) {
  return (
    <Suspense fallback={null}>
      {name === "add-chain" ? <AddChainRoute /> : <AddConnectionRoute />}
    </Suspense>
  );
}

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const SECTIONS: Record<SettingsSection, { labelKey: AppKey; icon: Icon }> = {
  officials: { labelKey: "oversight.settings.nav.officials", icon: Persons },
  approvals: { labelKey: "oversight.settings.nav.approvals", icon: ListCheck },
  "sign-in": { labelKey: "oversight.settings.nav.signIn", icon: Key },
  brand: { labelKey: "oversight.settings.nav.brand", icon: Palette },
  connections: { labelKey: "oversight.settings.nav.connections", icon: PlugConnection },
  "api-keys": { labelKey: "oversight.settings.nav.apiKeys", icon: Code },
  boundaries: { labelKey: "oversight.settings.nav.boundaries", icon: Layers },
  "visit-rules": { labelKey: "oversight.settings.nav.visitRules", icon: MapPin },
  audit: { labelKey: "oversight.settings.nav.audit", icon: ShieldCheck },
  security: { labelKey: "oversight.settings.nav.security", icon: ShieldKeyhole },
  plan: { labelKey: "oversight.settings.nav.plan", icon: CreditCard },
  devices: { labelKey: "oversight.settings.nav.devices", icon: Smartphone },
};

function Section({ section, session }: { section: SettingsSection; session: OversightSession }) {
  switch (section) {
    case "officials":
      return <OfficialsSection session={session} />;
    case "approvals":
      return <ApprovalsSection session={session} />;
    case "sign-in":
      return <SignInSection session={session} />;
    case "brand":
      return <BrandSection session={session} />;
    case "connections":
      return <ConnectionsSection session={session} />;
    case "api-keys":
      return <ApiKeysSection session={session} />;
    case "boundaries":
      return <BoundariesSection session={session} />;
    case "visit-rules":
      return <VisitRulesSection session={session} />;
    case "audit":
      return <AuditSection session={session} />;
    case "security":
      return <SecuritySection session={session} />;
    case "plan":
      return <PlanSection session={session} />;
    case "devices":
      return <DevicesSection session={session} />;
  }
}

export function SettingsWindow({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const phone = usePhone();
  const { section, sheet, openSheet, closeSheet, isOpen, go, close } = useSettingsWindow();
  const [stacked, setStacked] = useState<ReactNode>(null);
  const [query, setQuery] = useState("");
  const mine = useMemo(() => settingsSectionsFor(session.can), [session.can]);
  const hide = useCallback(() => {
    setStacked(null);
    if (sheet) closeSheet();
  }, [sheet, closeSheet]);
  const stack = useMemo(
    () => ({ show: (node: ReactNode) => setStacked(node), open: openSheet, hide }),
    [hide, openSheet],
  );
  const stackedNode = stacked ?? (sheet ? <NamedSheet name={sheet} /> : null);

  if (!isOpen) return null;
  // An address that names a section this official may not open shows their first one.
  const current = section && mine.includes(section) ? section : (mine[0] ?? null);
  const words = query.trim().toLowerCase();
  const shown = mine.filter((s) => !words || t(SECTIONS[s].labelKey).toLowerCase().includes(words));

  return (
    <OverlaySheet
      above={stackedNode ? 1 : 0}
      kicker={text(session.authority.name)}
      stacked={stackedNode}
      title={t("oversight.settings.title")}
      width="full"
      onClose={() => {
        setStacked(null);
        close();
      }}
    >
      {current === null ? (
        <EmptyState
          icon={<Gear aria-hidden className="size-5" />}
          title={t("oversight.settings.none.title")}
          why={t("oversight.settings.none.why")}
        />
      ) : (
        <SettingsStackProvider value={stack}>
          <div className="flex min-h-full flex-col gap-5 lg:flex-row lg:gap-6">
            {phone ? (
              <Picker
                label={t("oversight.settings.nav.label")}
                options={mine.map((s) => ({ id: s, label: t(SECTIONS[s].labelKey) }))}
                value={current}
                onChange={(id) => {
                  const next = mine.find((s) => s === id);
                  if (next) go(next);
                }}
              />
            ) : (
              <nav
                aria-label={t("oversight.settings.nav.label")}
                className="flex w-full shrink-0 flex-col lg:sticky lg:top-0 lg:w-62 lg:self-start"
              >
                <TextField
                  aria-label={t("oversight.settings.nav.search")}
                  className="mb-1.5"
                  value={query}
                  onChange={setQuery}
                >
                  <Label className="sr-only">{t("oversight.settings.nav.search")}</Label>
                  <div className="relative">
                    <Magnifier
                      aria-hidden
                      className="pointer-events-none absolute inset-s-2.5 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <Input
                      className="w-full ps-8 text-sm"
                      placeholder={t("oversight.settings.nav.search")}
                    />
                  </div>
                </TextField>
                <p className="px-3 py-2 text-xs font-semibold tracking-wide text-muted">
                  {session.authority.shortName}
                </p>
                <ListBox
                  aria-label={t("oversight.settings.nav.label")}
                  className="p-1.5"
                  disallowEmptySelection
                  selectedKeys={[current]}
                  selectionMode="single"
                  onSelectionChange={(keys) => {
                    const id = [...keys][0];
                    const next = mine.find((s) => s === id);
                    if (!next) return;
                    setStacked(null);
                    go(next);
                  }}
                >
                  {shown.map((s) => {
                    const { icon: Glyph, labelKey } = SECTIONS[s];
                    return (
                      <ListBox.Item key={s} id={s} textValue={t(labelKey)}>
                        <span className="flex min-h-6 items-center gap-2.5">
                          <Glyph aria-hidden className="size-4 shrink-0" />
                          <span className="min-w-0 flex-1">{t(labelKey)}</span>
                        </span>
                      </ListBox.Item>
                    );
                  })}
                </ListBox>
                {shown.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-muted">
                    {t("oversight.settings.nav.noMatch")}
                  </p>
                ) : null}
                <p className="px-3 py-2 text-xs text-muted">{t("oversight.settings.nav.foot")}</p>
              </nav>
            )}
            <div className="min-w-0 flex-1">
              <Suspense fallback={<Loading rows={8} />}>
                <Section key={current} section={current} session={session} />
              </Suspense>
            </div>
          </div>
        </SettingsStackProvider>
      )}
    </OverlaySheet>
  );
}
