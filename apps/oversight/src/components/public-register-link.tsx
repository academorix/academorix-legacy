import { useRegisterSearch } from "@academorix/oversight-api/react";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";

/**
 * "On the public register": a link from an academy's page or drawer to what families see of it.
 * The public register is asked for the licence number, as anyone could; an academy it does not
 * list (an applicant) has no link.
 */
export function PublicRegisterLink({
  licenceNumber,
  name,
  className = "",
}: {
  licenceNumber: string;
  /** The academy's name, for the link's accessible name. */
  name: string;
  className?: string;
}) {
  const { t } = useI18n();
  const found = useRegisterSearch({ q: licenceNumber, limit: 1 });
  const card = found.data?.items.find((c) => c.licence.number === licenceNumber);
  if (!card) return null;
  return (
    <Link
      aria-label={t("oversight.academy.onPublicRegisterLabel", { name })}
      className={`rounded-sm underline underline-offset-2 outline-offset-2 hover:no-underline focus-visible:outline-2 focus-visible:outline-focus ${className}`}
      to={`/register/${card.slug}`}
    >
      {t("oversight.academy.onPublicRegister")}
    </Link>
  );
}
