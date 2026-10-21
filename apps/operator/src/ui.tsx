import { CircleExclamation } from "@gravity-ui/icons";
import { Button, Spinner } from "@heroui/react";
import type { ReactNode } from "react";

import { useT } from "./lib/i18n";

/* Page header + the three states every screen has (docs/standards/ui.md §5). */

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <h1 className="font-heading text-3xl font-extrabold uppercase">{title}</h1>
      {children}
    </header>
  );
}

export function Loading() {
  const t = useT();
  return (
    <div className="flex justify-center py-16">
      <Spinner aria-label={t("ops.state.loading")} />
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center" role="alert">
      <CircleExclamation aria-hidden className="size-6 text-danger" />
      <p className="text-sm">{t("ops.state.error")}</p>
      <Button size="sm" variant="secondary" onPress={onRetry}>
        {t("ops.state.retry")}
      </Button>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-16 text-center text-sm text-muted">{children}</p>;
}
