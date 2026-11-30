import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { useFmt } from "@/functions/format.function";
import {
  INTEGRITY_MAX,
  type integrityProblem,
  type IntegrityDraft,
} from "@/functions/integrity-line.function";
import { useI18n } from "@/components/i18n/i18n";

/**
 * The inspector's integrity line, asked at the sign-off: that nothing was offered, or what was (a role and a few
 * words, never a person). It is required, and it is the inspector's own: nothing here goes to the academy.
 */
export function IntegrityField({
  value,
  onChange,
  problem,
}: {
  value: IntegrityDraft;
  onChange: (next: IntegrityDraft) => void;
  problem: ReturnType<typeof integrityProblem>;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  return (
    <section className="space-y-3">
      <h3 className="font-semibold">{t("oversight.checklist.integrity.title")}</h3>
      <p className="text-sm text-muted">{t("oversight.checklist.integrity.body")}</p>
      <ChoiceCards
        columns={2}
        label={t("oversight.checklist.integrity.label")}
        options={[
          {
            id: "none",
            label: t("oversight.checklist.integrity.none"),
            description: t("oversight.checklist.integrity.noneHint"),
          },
          {
            id: "declared",
            label: t("oversight.checklist.integrity.declared"),
            description: t("oversight.checklist.integrity.declaredHint"),
          },
        ]}
        value={value.offered}
        onChange={(offered) => onChange({ ...value, offered })}
      />
      {problem === "choose" ? (
        <p className="text-sm text-danger" role="alert">
          {t("oversight.checklist.integrity.error.choose")}
        </p>
      ) : null}
      {value.offered === "declared" ? (
        <CountedText
          counter={t("oversight.checklist.integrity.counter", {
            count: n(value.declaration.length),
            max: n(INTEGRITY_MAX),
          })}
          description={t("oversight.checklist.integrity.declarationHint")}
          errorMessage={
            problem === "declaration"
              ? t("oversight.checklist.integrity.error.declaration")
              : problem === "long"
                ? t("oversight.checklist.problem.text_long")
                : problem === "person"
                  ? t("oversight.person.refused")
                  : undefined
          }
          label={t("oversight.checklist.integrity.declaration")}
          max={INTEGRITY_MAX}
          rows={3}
          value={value.declaration}
          onChange={(declaration) => onChange({ ...value, declaration })}
        />
      ) : null}
    </section>
  );
}
