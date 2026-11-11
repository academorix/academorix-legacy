import { Description, Label, Switch } from "@heroui/react";
import { useEffect, useState } from "react";

import {
  desktopOpensAtLogin,
  desktopPlatform,
  desktopShellPrefs,
  isDesktop,
  setDesktopOpensAtLogin,
  setDesktopShellPrefs,
  type ShellPrefs,
} from "@/lib/desktop";
import { useDesktopT } from "@/lib/desktop-i18n";

/**
 * "This computer" in Preferences, in the desktop app only: the same three switches as the
 * first-run welcome (open at login, the menu-bar / tray icon, the unread badge), so a hidden
 * tray icon can be brought back. Kept by the shell on this device, not with the person.
 */
export function DesktopShellPreferences() {
  const dt = useDesktopT();
  const [prefs, setPrefs] = useState<ShellPrefs | null>(null);
  const [atLogin, setAtLogin] = useState(false);
  const [loginFailed, setLoginFailed] = useState(false);

  useEffect(() => {
    if (!isDesktop()) return;
    void desktopShellPrefs().then(setPrefs);
    void desktopOpensAtLogin().then(setAtLogin);
  }, []);

  if (!prefs) return null;
  const mac = desktopPlatform() === "mac";
  const change = (next: ShellPrefs) => {
    setPrefs(next);
    void setDesktopShellPrefs(next).then(setPrefs);
  };
  const row = (label: string, on: boolean, onChange: (on: boolean) => void) => (
    <Switch isSelected={on} onChange={onChange}>
      <Switch.Content className="flex w-full items-center justify-between gap-4 py-1.5">
        <Label>{label}</Label>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  );

  return (
    <div className="flex flex-col gap-1 py-3">
      <div className="min-w-0">
        <Label>{dt("console.prefs.desktop")}</Label>
        <Description>{dt("console.prefs.desktop.hint")}</Description>
      </div>
      {row(dt("console.desktop.welcome.login.openAtLogin"), atLogin, (on) => {
        setAtLogin(on);
        setLoginFailed(false);
        void setDesktopOpensAtLogin(on).then((r) => {
          setAtLogin(r.enabled);
          setLoginFailed(r.failed);
        });
      })}
      {loginFailed ? (
        <p className="type-small text-muted" role="status">
          {dt("console.desktop.welcome.login.failed")}
        </p>
      ) : null}
      {row(
        dt(mac ? "console.desktop.welcome.login.menuBar" : "console.desktop.welcome.login.tray"),
        prefs.tray,
        (on) => change({ ...prefs, tray: on }),
      )}
      {row(
        dt(
          mac
            ? "console.desktop.welcome.login.dockBadge"
            : "console.desktop.welcome.login.taskbarBadge",
        ),
        prefs.badge,
        (on) => change({ ...prefs, badge: on }),
      )}
      {row(dt("console.prefs.desktop.sounds"), prefs.sounds !== false, (on) =>
        change({ ...prefs, sounds: on }),
      )}
    </div>
  );
}
