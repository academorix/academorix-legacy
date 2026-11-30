import { useDesktopT } from "@/functions/desktop-i18n.function";

/**
 * In the desktop app, where "Add a passkey" would be: a passkey is made by a web page, and the
 * app's window is not one, so the action is not offered here and this line says where it is.
 */
export default function DesktopPasskeyNote() {
  const dt = useDesktopT();
  return (
    <p className="type-small text-pretty text-muted" data-testid="desktop-passkey-note">
      {dt("console.desktop.security.passkeyInBrowser")}
    </p>
  );
}
