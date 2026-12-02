import { useConnectorStaffSwitch, useSetConnectorStaffSwitch } from "@academorix/api/react";
import { Label, Switch } from "@heroui/react";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

/*
 * Sidekick settings → Academy → "Outside assistants for staff" (ACA-2716): the academy's own switch
 * for staff connector grants (`ai.connectors.staff`, off by default). Shown only while the server
 * answers it: the flag off is not_found, someone who doesn't manage the academy's AI is refused,
 * and both hide the section. Only the academy's owner may change it (`canChange`, the server's
 * answer); everyone else sees it read-only. Turning it off stops every staff grant at once.
 */
export function StaffConnectorsSwitch() {
  const t = useT();
  const q = useConnectorStaffSwitch();
  const set = useSetConnectorStaffSwitch();
  if (!q.data) return null;
  const s = q.data;
  return (
    <section
      aria-labelledby="sidekick-staff-connectors"
      className="space-y-2 rounded-surface border border-separator px-4 py-3"
      data-testid="sidekick-staff-connectors"
    >
      <h3 className="type-small m-0 font-semibold" id="sidekick-staff-connectors">
        {t("console.assistant.staffConnectors.heading")}
      </h3>
      <p className="type-small m-0 text-muted">{t("console.assistant.staffConnectors.body")}</p>
      <Switch
        isDisabled={!s.canChange || set.isPending}
        isSelected={s.on}
        onChange={(next) =>
          set.mutate(next, {
            onSuccess: () => notify.success(t("console.assistant.staffConnectors.saved")),
            onError: (e) => notify.danger(errorSentence(e)),
          })
        }
      >
        <Switch.Content className="min-h-11 sm:min-h-8">
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Label>{t("console.assistant.staffConnectors.switch")}</Label>
        </Switch.Content>
      </Switch>
      <p className="type-caption m-0 ps-12" role="status">
        {s.on
          ? t("console.assistant.staffConnectors.stateOn")
          : t("console.assistant.staffConnectors.stateOff")}
      </p>
      {s.canChange ? null : (
        <p className="type-caption m-0 ps-12 text-muted">
          {t("console.assistant.staffConnectors.ownerOnly")}
        </p>
      )}
    </section>
  );
}
