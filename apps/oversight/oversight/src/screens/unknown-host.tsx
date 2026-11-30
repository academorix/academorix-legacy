import { EnvironmentStrip } from "@/components/environment-strip/environment-strip";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { useT } from "@/components/i18n/i18n";

/*
 * A host no authority serves (the sign-in context's `unknown_host`): a result, not an error. The
 * plain page says so and names nothing: not which hosts exist, not an authority (the answer holds
 * none), and offers no way in.
 */
export function UnknownHostScreen() {
  const t = useT();
  return (
    <div className="flex min-h-screen flex-col">
      <EnvironmentStrip />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col p-6 sm:p-10">
        <div className="flex items-center justify-end gap-1">
          <ThemeToggle />
          <LanguageMenu />
        </div>
        <div className="flex flex-1 flex-col justify-center gap-3 py-8">
          <h1 className="type-page-title">{t("oversight.signIn.unknownHost.title")}</h1>
          <p className="text-muted">{t("oversight.signIn.unknownHost.body")}</p>
        </div>
        <PoweredBy className="justify-center" />
      </main>
    </div>
  );
}
