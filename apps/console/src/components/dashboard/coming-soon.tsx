import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";

import { EmptyNote, PageHeader } from "./ui";

/*
 * The one "Coming soon" page. A module that is off in this environment (module flags,
 * `@academorix/api` MODULE_FLAGS) and a settings section that isn't built yet both render
 * this — never a screen on demo data. The nav and ⌘K simply don't list a hidden module.
 */
export function ComingSoon({
  name,
  children,
  backTo = "/",
}: {
  /** What is coming ("Payroll", "Security"). */
  name: string;
  /** Replaces the default line under the title. */
  children?: ReactNode;
  backTo?: string;
}) {
  const t = useT();
  return (
    <div className="mx-auto max-w-2xl space-y-6" data-testid="coming-soon">
      <title>{`${name} · ${t("common.comingSoon")} · Academorix Console`}</title>
      <PageHeader title={name} />
      <div className="rounded-lg border border-separator">
        <EmptyNote illustration="onboarding" title={t("common.comingSoon")}>
          {children ?? t("console.comingSoon.body", { name })}
        </EmptyNote>
        <div className="flex justify-center pb-6">
          <Link to={backTo}>
            <Button className="min-h-11 sm:min-h-9" size="sm" variant="secondary">
              {t("console.comingSoon.back")}
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
