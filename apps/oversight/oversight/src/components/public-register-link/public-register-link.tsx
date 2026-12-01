import { useRegisterSearch } from "@academorix/oversight-api/react";

import { ActionLink } from "@/components/pressable/pressable";
import { useI18n } from "@/components/i18n/i18n";

/**
 * "On the public register": a link from an academy's page or drawer to what families see of it.
 * The public register is asked for the licence number, as anyone could; an academy it does not
 * list (an applicant) has no link.
 */
export function PublicRegisterLink({
  licenceNumber,
  name,
  className,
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
    <ActionLink
      className={className}
      href={`/register/${card.slug}`}
      label={t("oversight.academy.onPublicRegisterLabel", { name })}
    >
      {t("oversight.academy.onPublicRegister")}
    </ActionLink>
  );
}
