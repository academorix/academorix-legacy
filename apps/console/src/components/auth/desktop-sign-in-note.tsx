import { useDesktopT } from "@/lib/desktop-i18n";

/**
 * Under the password form in the desktop app's window: why the other ways to sign in are not
 * here (they finish in a browser), so nobody hunts for them.
 */
export default function DesktopSignInNote() {
  const dt = useDesktopT();
  return <p className="type-small text-pretty text-muted">{dt("console.desktop.signIn.note")}</p>;
}
