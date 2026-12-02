import { Description, FieldError, Input, TextField } from "@heroui/react";

import { FieldLabel } from "@/components/field-label/field-label";
import { Picker } from "@/components/picker/picker";
import { useFmt } from "@/functions/format.function";
import {
  REPRESENTATIVE_NAME_MAX,
  REPRESENTATIVE_ROLES,
  type RepresentativeProblem,
} from "@/functions/handshake.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Who stands for the academy: a role and a name as the person gives it. Always an adult, never a child; the name is
 * free text, so it is refused when it holds a person (a reference to a child, an email address, an identifying
 * number). Used wherever the academy confirms or signs: the academy's own screen, the public page and the
 * inspector's phone when it is handed over.
 */

export function RepresentativeFields({
  role,
  name,
  problems,
  onRole,
  onName,
}: {
  role: string | null;
  name: string;
  /** What the last press found wrong, shown at the fields. */
  problems: readonly RepresentativeProblem[];
  onRole: (role: string | null) => void;
  onName: (name: string) => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const nameProblem = problems.find((p) => p !== "role");
  return (
    <div className="space-y-4">
      <Picker
        isRequired
        errorMessage={t("oversight.handshake.rep.roleNeeded")}
        isInvalid={problems.includes("role")}
        label={t("oversight.handshake.rep.role")}
        options={REPRESENTATIVE_ROLES.map((id) => ({
          id,
          label: t(`oversight.presence.role.${id}`),
        }))}
        value={role}
        onChange={onRole}
      />
      <TextField
        isRequired
        className="w-full"
        isInvalid={nameProblem !== undefined}
        maxLength={REPRESENTATIVE_NAME_MAX}
        value={name}
        onChange={onName}
      >
        <FieldLabel>{t("oversight.handshake.rep.name")}</FieldLabel>
        <Input autoComplete="off" className="text-base sm:text-sm" />
        <Description>{t("oversight.handshake.rep.nameHint")}</Description>
        {nameProblem ? (
          <FieldError>
            {nameProblem === "person"
              ? t("oversight.person.refused")
              : nameProblem === "long"
                ? t("oversight.handshake.rep.nameLong", { max: n(REPRESENTATIVE_NAME_MAX) })
                : t("oversight.handshake.rep.nameNeeded")}
          </FieldError>
        ) : null}
      </TextField>
    </div>
  );
}
