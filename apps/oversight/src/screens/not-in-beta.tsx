import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/kit-console/empty-state";
import { useT } from "@/lib/i18n";
import { homeFor } from "@/lib/nav";
import { useSessionContext } from "@/lib/session";

/** An address with no screen in this beta: a plain state that says so and offers the way back. */
export function NotInBetaScreen() {
  const t = useT();
  const navigate = useNavigate();
  const session = useSessionContext();
  return (
    <EmptyState
      action={
        <Button
          size="sm"
          variant="secondary"
          onPress={() => void navigate(homeFor(session.can.sections))}
        >
          {t("oversight.notInBeta.back")}
        </Button>
      }
      title={t("oversight.notInBeta.title")}
      why={t("oversight.notInBeta.body")}
    />
  );
}
