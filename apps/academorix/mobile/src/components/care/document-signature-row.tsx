/*
 * One form waiting for a signature (or already answered): the child's face, the form's title, who
 * it is for, its status and the due date. The whole row opens the sign screen. Pending forms carry
 * the one "Sign" pill; every other state is a word, never colour alone.
 */
import type { SignatureRequestView } from "@academorix/api";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";

import { SIGNATURE_LABEL } from "@/src/components/care/document-labels";
import { splitName } from "@/src/components/safety/labels";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { Face } from "@/src/components/ui/staff-avatar";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

export function DocumentSignatureRow({ request: s }: { request: SignatureRequestView }) {
  const { t } = useI18n();
  const status = s.effectiveStatus;
  const { firstName, lastName } = splitName(s.athleteName);
  const subtitle =
    s.dueOn && status === "pending"
      ? t("mobile.documents.sigDetailDue", {
          athlete: s.athleteName,
          status: t(SIGNATURE_LABEL[status]),
          date: shortDate(s.dueOn),
        })
      : t("mobile.documents.sigDetail", {
          athlete: s.athleteName,
          status: t(SIGNATURE_LABEL[status]),
        });
  return (
    <StripeRow
      testID={`documents.sign.${s.id}`}
      title={s.templateTitle}
      subtitle={subtitle}
      leading={
        <Face
          kind="athlete"
          size="sm"
          firstName={firstName}
          lastName={lastName}
          seed={s.athleteId}
        />
      }
      trailing={
        status === "pending" ? (
          <Pill label={t("mobile.documents.sign")} tone="accent" icon={null} rowHeight />
        ) : (
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        )
      }
      onPress={() => router.push({ pathname: "/documents/sign/[id]", params: { id: s.id } })}
    />
  );
}
