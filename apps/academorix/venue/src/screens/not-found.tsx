import { StatePage } from "@academorix/web-ui/states";
import { Link } from "@heroui/react";

import { useT } from "@/components/i18n/venue-i18n";
import { CONSOLE_HOME_PATH } from "@/constants/product.constant";

/** An address under `/venue` that no screen answers: a calm page inside the shell, with the way back to the console. */
export function NotFoundScreen() {
  const t = useT();
  return (
    <StatePage
      actions={
        // The console is another build: the way back is a document load.
        <Link className="font-semibold underline underline-offset-4" href={CONSOLE_HOME_PATH}>
          {t("console.routeError.back")}
        </Link>
      }
      body={t("console.routeError.notFoundBody")}
      illustration="error"
      title={t("console.planned.pageNotFound")}
    />
  );
}
