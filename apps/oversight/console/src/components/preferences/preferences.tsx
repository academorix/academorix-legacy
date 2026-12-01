import type { OversightSession } from "@academorix/oversight-api";
import { useSignOut } from "@academorix/oversight-api/react";
import {
  ArrowRightFromSquare,
  ChevronsExpandVertical,
  Display,
  Gear,
  Moon,
  Sun,
} from "@gravity-ui/icons";
import {
  Button,
  Dropdown,
  Header,
  Label,
  Separator,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import { useNavigate } from "react-router";

import { PersonAvatar } from "@/components/kit/kit";
import { useGuardedSignOut } from "@/components/inspector-status/inspector-status";
import { MenuButton } from "@/components/menu-button/menu-button";
import { dataMode } from "@/functions/backend.function";
import { useMode } from "@/components/brand/brand";
import { DENSITY_ORDER, useDensity } from "@/functions/density.function";
import { LanguageMenu, LanguageSection } from "@/components/language-picker/language-picker";
import { useI18n } from "@/components/i18n/i18n";
import { settingsSectionsFor, useSettingsWindow } from "@/functions/settings-window.function";
import { MODE_CHOICES, type ModeChoice } from "@/functions/theme.function";

/*
 * The per-browser preferences: language (in its own script, never a flag), light / dark and the
 * density of tables, lists and cards (comfortable, compact, dense; `lib/density.ts`).
 * Signed in, they live in the account menu at the foot of the rail (apps/academorix/help/src/internal/standards/ui.md 5e: "an
 * account menu at the foot of the rail"; the top bar carries no language switch). The public
 * pages and the sign-in have no rail: there the two controls sit in the header.
 */

const MODE_WORD = {
  light: "oversight.prefs.light",
  dark: "oversight.prefs.dark",
  system: "oversight.prefs.system",
} as const satisfies Record<ModeChoice, string>;
const MODE_ICON = { light: Sun, dark: Moon, system: Display } as const;

/** The account block at the foot of the rail: it opens the account menu, above it. */
export function AccountMenu({ session, rail }: { session: OversightSession; rail: boolean }) {
  const { t, td, text } = useI18n();
  const { mode, choice, setChoice } = useMode();
  const { density, setDensity } = useDensity();
  const navigate = useNavigate();
  const { signOut } = useSignOut();
  // A sign-out is held while anything waits on this phone (the inspector's outbox).
  const guarded = useGuardedSignOut();
  const { official } = session;
  const settings = useSettingsWindow();
  const settingsSections = settingsSectionsFor(session.can);
  const name = text(official.name);
  const role = td(`oversight.role.${official.role}`, official.role);

  return (
    <>
      <MenuButton
        className="min-w-60"
        label={t("oversight.shell.account")}
        placement="top start"
        renderTrigger={(open) => (
          <Button
            aria-label={rail ? `${t("oversight.shell.account")}: ${name}, ${role}` : undefined}
            data-testid="account-menu"
            className={
              rail
                ? "h-auto w-full justify-center px-0 py-1.5"
                : "h-auto w-full justify-start gap-2.5 px-2 py-1.5 text-start"
            }
            variant="ghost"
            onPress={open}
          >
            <PersonAvatar person={official} />
            {rail ? null : (
              <>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate text-sm font-semibold">{name}</span>
                  <span className="block truncate text-xs font-normal text-muted">{role}</span>
                </span>
                <ChevronsExpandVertical aria-hidden className="size-4 shrink-0 text-muted" />
              </>
            )}
          </Button>
        )}
      >
        <Dropdown.Section
          selectedKeys={new Set([choice ?? mode])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const next = keys === "all" ? null : [...keys][0];
            const found = MODE_CHOICES.find((m) => m === next);
            if (found) setChoice(found);
          }}
        >
          <Header>{t("oversight.prefs.theme")}</Header>
          {MODE_CHOICES.map((m) => {
            const word = t(MODE_WORD[m]);
            return (
              <Dropdown.Item key={m} id={m} textValue={word}>
                <Dropdown.ItemIndicator />
                <Label>{word}</Label>
              </Dropdown.Item>
            );
          })}
        </Dropdown.Section>
        <Separator />
        <Dropdown.Section
          selectedKeys={new Set([density])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const next = keys === "all" ? null : [...keys][0];
            const found = DENSITY_ORDER.find((d) => d === next);
            if (found) setDensity(found);
          }}
        >
          <Header>{t("oversight.prefs.density")}</Header>
          {DENSITY_ORDER.map((d) => {
            const word = t(`oversight.prefs.density.${d}`);
            return (
              <Dropdown.Item key={d} id={d} textValue={word}>
                <Dropdown.ItemIndicator />
                <Label>{word}</Label>
              </Dropdown.Item>
            );
          })}
        </Dropdown.Section>
        <LanguageSection separated />
        {settingsSections.length > 0 ? (
          <>
            <Separator />
            <Dropdown.Section>
              <Dropdown.Item
                id="settings"
                textValue={t("oversight.settings.title")}
                onAction={() => settings.open(settingsSections[0]!)}
              >
                <Gear aria-hidden className="size-4" />
                <Label>{t("oversight.settings.title")}</Label>
              </Dropdown.Item>
            </Dropdown.Section>
          </>
        ) : null}
        <Separator />
        <Dropdown.Section>
          <Dropdown.Item
            id="sign-out"
            textValue={t("oversight.shell.signOut")}
            variant="danger"
            onAction={() =>
              guarded.request(
                signOut,
                () => void navigate(dataMode === "http" ? "/signed-out" : "/"),
              )
            }
          >
            <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
            <Label>{t("oversight.shell.signOut")}</Label>
          </Dropdown.Item>
        </Dropdown.Section>
      </MenuButton>
      {guarded.hold}
    </>
  );
}

export function ThemeToggle() {
  const { t } = useI18n();
  const { mode, choice, setChoice } = useMode();
  return (
    <ToggleButtonGroup
      aria-label={t("oversight.prefs.theme")}
      disallowEmptySelection
      selectedKeys={new Set([choice ?? mode])}
      selectionMode="single"
      size="sm"
      onSelectionChange={(keys) => {
        const found = MODE_CHOICES.find((m) => m === [...keys][0]);
        if (found) setChoice(found);
      }}
    >
      {MODE_CHOICES.map((m) => {
        const Icon = MODE_ICON[m];
        return (
          <ToggleButton key={m} isIconOnly aria-label={t(MODE_WORD[m])} id={m}>
            <Icon aria-hidden className="size-4" />
          </ToggleButton>
        );
      })}
    </ToggleButtonGroup>
  );
}

export { LanguageMenu };
