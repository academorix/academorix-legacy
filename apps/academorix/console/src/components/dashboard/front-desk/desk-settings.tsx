import type { useDeskBranch } from "@academorix/api/react";
import { useScopeLabel } from "@academorix/tenancy";
import { Alert, Button } from "@heroui/react";

import { notify } from "@/components/platform/notify";
import type { DeskIdle } from "@/functions/desk-idle.function";
import { useT } from "@/components/i18n/i18n";

import { errorText } from "../commerce/kit";
import { SelectField } from "../pickers";

/*
 * The desk's two persona settings on the console (spec 057 V.28):
 *   `DeskBranchSelect`  the branch the desk opens on (`frontDesk.defaultBranch`); a pick is
 *                       saved for the member, for next time and every device;
 *   `DeskIdleNotice`    the idle sign-out (`frontDesk.kiosk.autoSignOutMinutes`): says how long
 *                       the desk stays signed in, and warns in the last minute.
 */

/** Renders nothing with one branch or none (nothing to choose, nothing filtered). */
export function DeskBranchSelect({ desk }: { desk: ReturnType<typeof useDeskBranch> }) {
  const t = useT();
  const scopeLabel = useScopeLabel();
  if (!desk.branch) return null;
  return (
    <SelectField
      hideLabel
      className="w-48"
      isDisabled={desk.saving}
      label={scopeLabel("branch")}
      options={desk.branches.map((b) => ({ id: b.id, label: b.name }))}
      value={desk.branch.id}
      variant="secondary"
      onChange={(id) => {
        if (!id) return;
        desk.choose(id, (e) =>
          notify.danger(t("console.rest.reception.branch.saveFailed"), {
            description: errorText(e),
          }),
        );
      }}
    />
  );
}

export function DeskIdleNotice({ idle, minutes }: { idle: DeskIdle; minutes: number }) {
  const t = useT();
  if (!idle.warning)
    return (
      <p className="type-caption text-muted">
        {t("console.rest.reception.idle.hint", { minutes })}
      </p>
    );
  return (
    <Alert role="alert" status="warning">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>
          {t("console.rest.reception.idle.warning", { seconds: idle.seconds })}
        </Alert.Title>
        <Alert.Description>{t("console.rest.reception.idle.warningHint")}</Alert.Description>
      </Alert.Content>
      <Button size="sm" variant="secondary" onPress={idle.stay}>
        {t("console.rest.reception.idle.stay")}
      </Button>
    </Alert>
  );
}
