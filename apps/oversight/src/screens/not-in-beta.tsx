import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { useT } from "@/lib/i18n";
import { homeFor } from "@/lib/nav";
import { useSessionContext } from "@/lib/session";

/** An address with no screen in this beta: a plain state that says so and offers the way back. */
export function NotInBetaScreen() {
  const t = useT();
  const navigate = useNavigate();
  const session = useSessionContext();
  return (
    <EmptyState>
      <EmptyState.Header>
        <EmptyState.Title>{t("oversight.notInBeta.title")}</EmptyState.Title>
        <EmptyState.Description>{t("oversight.notInBeta.body")}</EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => void navigate(homeFor(session.can.sections))}
        >
          {t("oversight.notInBeta.back")}
        </Button>
      </EmptyState.Content>
    </EmptyState>
  );
}
