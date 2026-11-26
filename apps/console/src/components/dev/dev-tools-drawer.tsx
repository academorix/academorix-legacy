import type { DemoAccount } from "@academorix/api";
import { useDemoAccounts } from "@academorix/api/react";
import { ArrowRight, Wrench } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { EmptyState } from "@/components/platform";
import { useT } from "@/lib/i18n";

/*
 * Dev tools (R1-07). The seed accounts of a local build, moved out of the sign-in form into a
 * drawer opened by a small button. It exists only in a local build: the sign-in route imports this
 * file dynamically behind `import.meta.env.DEV`, so a production bundle holds neither the code nor
 * a seed email (the accounts come from the local-only endpoint; nothing is written in the source).
 * `scripts/dev-tools-guard.test.mjs` keeps it that way.
 */
export default function DevTools({ onPick }: { onPick: (email: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex justify-center">
        <Button
          data-testid="dev-tools-button"
          size="sm"
          variant="ghost"
          onPress={() => setOpen(true)}
        >
          <Wrench aria-hidden className="size-4" />
          {t("console.dev.button")}
        </Button>
      </div>
      <OverlaySheet
        ariaLabel={t("console.dev.title")}
        isOpen={open}
        size="sm"
        onOpenChange={setOpen}
      >
        <DevAccounts
          onPick={(email) => {
            onPick(email);
            setOpen(false);
          }}
        />
      </OverlaySheet>
    </>
  );
}

function DevAccounts({ onPick }: { onPick: (email: string) => void }) {
  const t = useT();
  const demo = useDemoAccounts();
  const accounts = (demo.data ?? []).filter((a: DemoAccount) => a.consoleRole);
  return (
    <ResourceDrawer subtitle={t("console.dev.hint")} title={t("console.dev.title")}>
      {accounts.length === 0 ? (
        <EmptyState title={t("console.dev.empty")} why={t("console.dev.emptyBody")} />
      ) : (
        <section aria-labelledby="dev-accounts" className="space-y-2" data-testid="dev-accounts">
          <h3 className="type-label text-muted" id="dev-accounts">
            {t("mobile.auth.devSeed.title")}
          </h3>
          <ul className="space-y-2">
            {accounts.map((a) => (
              <li key={a.email}>
                <Button
                  fullWidth
                  className="h-auto justify-between py-3 text-start"
                  onPress={() => onPick(a.email)}
                >
                  <span className="min-w-0">
                    <span className="block font-semibold">
                      {a.name}
                      {a.consoleRole ? (
                        <span className="type-small ms-2 font-normal text-muted">
                          {t.dynamic(`console.shell.role.${a.consoleRole}`, a.consoleRole)}
                        </span>
                      ) : null}
                    </span>
                    <span className="type-small block truncate font-normal text-muted" dir="ltr">
                      {a.email}
                    </span>
                  </span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 rtl:-scale-x-100" />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </ResourceDrawer>
  );
}
