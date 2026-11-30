import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/kit-console/empty-state";
import { useT } from "@/components/i18n/i18n";
import { homeFor } from "@/functions/nav.function";
import { useSessionContext } from "@/functions/session.function";

/*
 * A section the official's role does not include, said in words (design canvas, board
 * CcReports "Reports aren't open to you"): what the section needs, what their role does instead,
 * and the way to the page that is theirs. The server refuses the section either way.
 */
export function ReportsNoAccessScreen() {
  const t = useT();
  const navigate = useNavigate();
  const session = useSessionContext();
  return (
    <EmptyState
      action={
        <Button
          size="sm"
          variant="primary"
          onPress={() => void navigate(homeFor(session.can.sections))}
        >
          {t("oversight.noAccess.reports.go")}
        </Button>
      }
      title={t("oversight.noAccess.reports.title")}
      why={t("oversight.noAccess.reports.body")}
    />
  );
}
