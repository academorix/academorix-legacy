import { ShieldExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { RaiseConcernDrawer } from "./raise-concern-drawer";
import { useShowRaiseConcern } from "./use-raise-concern";

/**
 * The "Raise a concern" button and its drawer, for anyone whose grants carry `safeguarding.concern.raise` (the server's
 * answer: owner, admin, branch manager, front desk, finance, coaches). Renders nothing otherwise. The concern goes to the
 * DSL rota; the person who raised it can't read the case back (by design).
 */
export function RaiseConcernAction({
  variant = "secondary",
}: {
  variant?: "primary" | "secondary" | "ghost";
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const show = useShowRaiseConcern();
  if (!show) return null;
  return (
    <>
      <Button
        className="min-h-11 sm:min-h-9"
        size="sm"
        variant={variant}
        onPress={() => setOpen(true)}
      >
        <ShieldExclamation aria-hidden className="size-4" />
        {t("console.studio.dashboard.raiseConcern")}
      </Button>
      <RaiseConcernDrawer isOpen={open} onOpenChange={setOpen} />
    </>
  );
}
