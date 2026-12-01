import { Button, buttonVariants, Link } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";

import { StatePage } from "../state-page/state-page";

/**
 * The route error boundary (`errorElement`): a calm full-page state with the brand illustration
 * instead of React Router's developer screen. Try again reloads the address; the second way out is
 * the dashboard, a full page load so nothing of the failed screen is kept.
 */
export function RouteError() {
  const t = useT();
  return (
    <StatePage
      actions={
        <>
          <Button variant="primary" onPress={() => window.location.reload()}>
            {t("ops.state.retry")}
          </Button>
          <Link className={buttonVariants({ variant: "secondary" })} href="/">
            {t("ops.nav.dashboard")}
          </Link>
        </>
      }
      fullScreen
      illustration="error"
      role="alert"
      title={t("ops.state.error")}
    />
  );
}
