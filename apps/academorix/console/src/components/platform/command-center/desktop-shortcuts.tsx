import { isMac } from "@react-aria/utils";

import { isTauriShell } from "@/functions/desktop-env.function";
import { useDesktopT, type DesktopKey } from "@/functions/desktop-i18n.function";

import { ShortcutKbd } from "./shortcut-kbd";
import { DESKTOP_SHORTCUTS, type DesktopShortcutId } from "./shortcuts";

/**
 * The desktop app's own shortcuts (the native menu runs them), a group of the shortcuts sheet
 * shown only inside the app. Full screen is the operating system's key: ⌃⌘F on macOS, F11
 * elsewhere.
 */
const ROWS: readonly (readonly [DesktopShortcutId, DesktopKey])[] = [
  ["scheduleWindow", "console.desktop.menu.scheduleWindow"],
  ["reload", "console.desktop.menu.reload"],
  ["actualSize", "console.desktop.menu.actualSize"],
  ["zoomIn", "console.desktop.menu.zoomIn"],
  ["zoomOut", "console.desktop.menu.zoomOut"],
];

export default function DesktopShortcuts() {
  const dt = useDesktopT();
  return (
    <section aria-labelledby="shortcut-group-desktop" className="mb-6 break-inside-avoid">
      <h3 className="mb-1 type-label text-muted" id="shortcut-group-desktop">
        {dt("console.shortcuts.desktopGroup")}
      </h3>
      <dl className="divide-y divide-separator">
        {/* The schedule's own window is the Tauri app's (the Electron app has no second window yet). */}
        {ROWS.filter(([id]) => id !== "scheduleWindow" || isTauriShell()).map(([id, label]) => (
          <div key={id} className="flex items-start justify-between gap-4 py-2.5">
            <dt className="type-small">{dt(label)}</dt>
            <dd className="bidi-ltr shrink-0">
              <ShortcutKbd decorative={false} shortcut={DESKTOP_SHORTCUTS[id]} />
            </dd>
          </div>
        ))}
        <div className="flex items-start justify-between gap-4 py-2.5">
          <dt className="type-small">{dt("console.desktop.menu.fullScreen")}</dt>
          <dd className="bidi-ltr shrink-0">
            <ShortcutKbd
              always
              decorative={false}
              shortcut={isMac() ? { ctrl: true, mod: true, key: "F" } : { key: "F11" }}
            />
          </dd>
        </div>
      </dl>
    </section>
  );
}
