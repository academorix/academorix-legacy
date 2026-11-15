import type { OversightSession } from "@academorix/oversight-api";
import { useSignOut } from "@academorix/oversight-api/react";
import {
  ArrowRightFromSquare,
  ChevronsExpandVertical,
  Gear,
  Globe,
  Moon,
  Sun,
} from "@gravity-ui/icons";
import { Button, Dropdown, Header, Label, Separator } from "@heroui/react";
import { useNavigate } from "react-router";

import { PersonAvatar } from "@/components/kit";
import { IconButton } from "@/components/kit-console/icon-button";
import { MenuButton } from "@/components/menu-button";
import { useMode } from "@/lib/brand";
import { OVERSIGHT_LOCALES, useI18n, useOfferedLocales } from "@/lib/i18n";
import { settingsSectionsFor, useSettingsWindow } from "@/lib/settings-window";
import { otherMode, type Mode } from "@/lib/theme";

/*
 * The two per-browser preferences: language (in its own script, never a flag) and light / dark.
 * Signed in, they live in the account menu at the foot of the rail (docs/standards/ui.md 5e: "an
 * account menu at the foot of the rail"; the top bar carries no language switch). The public
 * pages and the sign-in have no rail: there the two controls sit in the header.
 */

const MODES: readonly Mode[] = ["light", "dark"];

/** The account block at the foot of the rail: it opens the account menu, above it. */
export function AccountMenu({ session, rail }: { session: OversightSession; rail: boolean }) {
  const { t, td, text, locale, setLocale } = useI18n();
  const { mode, setMode } = useMode();
  const offered = useOfferedLocales();
  const navigate = useNavigate();
  const { signOut } = useSignOut();
  const { official } = session;
  const settings = useSettingsWindow();
  const settingsSections = settingsSectionsFor(session.can);
  const name = text(official.name);
  const role = td(`oversight.role.${official.role}`, official.role);

  return (
    <MenuButton
      className="min-w-60"
      label={t("oversight.shell.account")}
      placement="top start"
      renderTrigger={(open) => (
        <Button
          aria-label={rail ? `${t("oversight.shell.account")}: ${name}, ${role}` : undefined}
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
        selectedKeys={new Set([mode])}
        selectionMode="single"
        onSelectionChange={(keys) => {
          const next = keys === "all" ? null : [...keys][0];
          const found = MODES.find((m) => m === next);
          if (found) setMode(found);
        }}
      >
        <Header>{t("oversight.prefs.theme")}</Header>
        {MODES.map((m) => {
          const word = t(m === "light" ? "oversight.prefs.light" : "oversight.prefs.dark");
          return (
            <Dropdown.Item key={m} id={m} textValue={word}>
              <Dropdown.ItemIndicator />
              <Label>{word}</Label>
            </Dropdown.Item>
          );
        })}
      </Dropdown.Section>
      {offered.length > 1 ? (
        <>
          <Separator />
          <Dropdown.Section
            selectedKeys={new Set([locale])}
            selectionMode="single"
            onSelectionChange={(keys) => {
              const next = keys === "all" ? null : [...keys][0];
              const found = offered.find((l) => l === next);
              if (found) setLocale(found);
            }}
          >
            <Header>{t("oversight.prefs.language")}</Header>
            {offered.map((l) => {
              const native = OVERSIGHT_LOCALES.get(l).nativeLabel;
              return (
                <Dropdown.Item key={l} id={l} textValue={native}>
                  <Dropdown.ItemIndicator />
                  <Label lang={l}>{native}</Label>
                </Dropdown.Item>
              );
            })}
          </Dropdown.Section>
        </>
      ) : null}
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
          onAction={() => void signOut().then(() => navigate("/"))}
        >
          <ArrowRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
          <Label>{t("oversight.shell.signOut")}</Label>
        </Dropdown.Item>
      </Dropdown.Section>
    </MenuButton>
  );
}

export function LanguageMenu() {
  const { t, locale, setLocale } = useI18n();
  const offered = useOfferedLocales();
  // An authority that works in one language has nothing to switch.
  if (offered.length < 2) return null;
  return (
    <MenuButton
      label={t("oversight.prefs.language")}
      selectedKeys={new Set([locale])}
      selectionMode="single"
      renderTrigger={(open) => (
        <IconButton label={t("oversight.prefs.language")} onPress={open}>
          <Globe aria-hidden className="size-4" />
        </IconButton>
      )}
      onSelectionChange={(keys) => {
        const next = keys === "all" ? null : [...keys][0];
        const found = offered.find((l) => l === next);
        if (found) setLocale(found);
      }}
    >
      {offered.map((l) => {
        const name = OVERSIGHT_LOCALES.get(l).nativeLabel;
        return (
          <Dropdown.Item key={l} id={l} textValue={name}>
            <Dropdown.ItemIndicator />
            <Label lang={l}>{name}</Label>
          </Dropdown.Item>
        );
      })}
    </MenuButton>
  );
}

export function ThemeToggle() {
  const { t } = useI18n();
  const { mode, setMode } = useMode();
  const next = otherMode(mode);
  return (
    <IconButton
      label={t(next === "light" ? "oversight.prefs.toLight" : "oversight.prefs.toDark")}
      onPress={() => setMode(next)}
    >
      {mode === "dark" ? (
        <Sun aria-hidden className="size-4" />
      ) : (
        <Moon aria-hidden className="size-4" />
      )}
    </IconButton>
  );
}
