import type { ModuleKey } from "@academorix/api";
import type { Story } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { CONSOLE_ROLE_KEYS } from "@academorix/access";

/** A console section = a top-level nav entry (group or link): the id `groupOf` / `currentNavItem` give. */
export type ConsoleSurface =
  | "overview"
  | "academy"
  | "people"
  | "teams-group"
  | "enrollment"
  | "schedule"
  | "attendance"
  | "coach-studio"
  | "development"
  | "health"
  | "competition"
  | "finance"
  | "commerce"
  | "front-desk"
  | "communication"
  | "marketing"
  | "reports-group"
  | "settings";

export type ConsoleRoleKey = (typeof CONSOLE_ROLE_KEYS)[number];
export type ConsoleStory = Story<
  ConsoleSurface,
  ConsoleRoleKey,
  ModuleKey,
  AcademorixMessageKey,
  string
>;
