import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/kit-console/empty-state";
import { useT } from "@/lib/i18n";
import { isDemo } from "@/lib/mode";
import { homeFor } from "@/lib/nav";
import { useSessionContext } from "@/lib/session";

/*
 * "Not available": the plain state of a page the official cannot open (apps/docs/src/internal/standards/ui.md 5g.7, "No
 * access"). It says the same whether the page is not theirs or does not exist, so nothing about what exists
 * leaks, says who to ask, and offers the way back.
 *
 *   forbidden  the section is not one the server granted this official
 *   unknown    the address has no page; in the demo it says the demo shows one path only
 */
export function NotAvailableScreen({ kind }: { kind: "forbidden" | "unknown" }) {
  const t = useT();
  const navigate = useNavigate();
  const session = useSessionContext();
  // Only the demo says the preview shows one path; a real environment says "Not available" for an unknown address.
  const beta = isDemo && kind === "unknown" && session.environment === "beta";
  return (
    <EmptyState
      action={
        <Button
          size="sm"
          variant="secondary"
          onPress={() => void navigate(homeFor(session.can.sections))}
        >
          {t("oversight.notAvailable.back")}
        </Button>
      }
      title={beta ? t("oversight.demo.unknownPage.title") : t("oversight.notAvailable.title")}
      why={beta ? t("oversight.demo.unknownPage.body") : t(`oversight.notAvailable.body.${kind}`)}
    />
  );
}
