import { YOU_PAGE_IDS, type YouPageId } from "./model";

/*
 * Who sees which half of the settings window, pure (owner test, 27 Nov 2026; ui.md 5e "Settings,
 * split in two"):
 *
 *   - "Your settings" (profile, sign-in and security, appearance, notifications, apps, privacy) are
 *     every console member's, a coach's too. Nothing here can take them away.
 *   - "Academy settings" are the settings shell's rule, decided by the server: an academy-level item
 *     needs the server's `tenant-settings` answer (Refine's access control, from the grants the server
 *     sent), and every item needs the person's grants to open its address and the plan to allow it
 *     (`offered`). There is no role check here: the input carries no role, only those answers.
 *
 * `use-settings-access.ts` feeds it the live answers; the window and the account menu draw the result.
 */

export interface SettingsAccessItem {
  id: string;
  /** "tenant": the academy-wide block; "scope": a branch-level section. */
  level: string;
}

export interface SettingsAccess<I extends SettingsAccessItem = SettingsAccessItem> {
  /** True until the server has answered the `tenant-settings` question. */
  loading: boolean;
  /** The server's `tenant-settings` answer. */
  showTenant: boolean;
  /** The academy items the person may open, in registry order. */
  items: readonly I[];
  ids: ReadonlySet<string>;
  /** Academy settings are offered. */
  academy: boolean;
  /** The first academy item the person may open, or null. */
  first: I | null;
  /** "Your settings": every page, for every member. */
  you: readonly YouPageId[];
}

export interface SettingsAccessInput<I extends SettingsAccessItem> {
  /** The server's answer to `tenant-settings`: `can` is undefined until it arrives. */
  tenant: { can: boolean | undefined; pending: boolean };
  /** The registry's items, in order. */
  items: readonly I[];
  /** The person's grants open the item's address and the plan allows it. */
  offered: (item: I) => boolean;
}

export function settingsAccessOf<I extends SettingsAccessItem>(
  input: SettingsAccessInput<I>,
): SettingsAccess<I> {
  const showTenant = input.tenant.can === true;
  const items = input.items.filter((i) => input.offered(i) && (i.level === "scope" || showTenant));
  return {
    loading: input.tenant.pending,
    showTenant,
    items,
    ids: new Set(items.map((i) => i.id)),
    academy: items.length > 0,
    first: items[0] ?? null,
    you: YOU_PAGE_IDS,
  };
}
