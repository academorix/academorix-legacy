import { useEndOrganizationSessions, useMyOrganizations } from "@academorix/api/react";
import { ArrowRightFromSquare } from "@gravity-ui/icons";
import { Button, Checkbox } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { useErrorText } from "../marketing/shared";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";

/*
 * "Sign everyone out now" (AuthRealmStates E issue, CTO 28 Nov 2026; board OrgSignInPolicy, the
 * single-sign-on section). Turning single sign-on on leaves the sessions people already have to
 * end on their own (policy B); this ends every member's sessions at once. Shown only when the
 * server says the caller manages the organization's sign-in (`canRename`, owners and admins); the
 * server refuses anyone else and audits the action in each academy.
 *
 * ui.md "Danger actions": an outlined danger button set apart at the end of its row; "Confirming":
 * the action affects other people, so a danger `ConfirmDialog` whose title names it, whose body
 * says who is affected, and whose button repeats the verb. The caller keeps the session they are
 * using unless they tick "Sign me out too"; then the page goes to sign-in.
 */

export function OrganizationSessionsCard({
  organizationId,
}: {
  organizationId: string | undefined;
}) {
  const t = useT();
  const errorText = useErrorText();
  const mine = useMyOrganizations(Boolean(organizationId));
  const end = useEndOrganizationSessions();
  const [open, setOpen] = useState(false);
  const [includeMine, setIncludeMine] = useState(false);
  const org = mine.data?.find((o) => o.id === organizationId) ?? null;
  // Presentation only: the server answers who manages the organization's sign-in.
  if (!org?.canRename || !organizationId) return null;

  const confirm = async () => {
    try {
      const r = await end.mutateAsync({ organizationId, includeMine });
      if (!r.keptMine) {
        window.location.assign("/sign-in");
        return;
      }
      notify.success(t("console.settings.organization.sessions.done", { count: r.people }));
    } catch (e) {
      notify.danger(t("console.settings.organization.sessions.failed"), {
        description: errorText(e),
      });
      throw e;
    }
  };

  return (
    <SettingsCard
      flush
      helper={t("console.settings.organization.sessions.helper")}
      title={t("console.settings.organization.sessions.title")}
    >
      <SettingsRows>
        <SettingsRow
          description={t("console.settings.organization.sessions.body", { name: org.name })}
          icon={<ArrowRightFromSquare className="rtl:-scale-x-100" />}
          title={t("console.settings.organization.sessions.action")}
          trailing={
            <Button
              className="shrink-0"
              size="sm"
              variant="danger-soft"
              onPress={() => {
                setIncludeMine(false);
                setOpen(true);
              }}
            >
              {t("console.settings.organization.sessions.action")}
            </Button>
          }
        />
      </SettingsRows>
      <ConfirmDialog
        isOpen={open}
        spec={{
          title: t("console.settings.organization.sessions.confirmTitle", { name: org.name }),
          tone: "danger",
          confirmLabel: t("console.settings.organization.sessions.confirmButton"),
          body: (
            <div className="space-y-3">
              <p>{t("console.settings.organization.sessions.confirmBody", { name: org.name })}</p>
              <Checkbox isSelected={includeMine} onChange={setIncludeMine}>
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span className="type-small text-foreground">
                    {t("console.settings.organization.sessions.includeMine")}
                  </span>
                </Checkbox.Content>
              </Checkbox>
            </div>
          ),
        }}
        onConfirm={confirm}
        onOpenChange={setOpen}
      />
    </SettingsCard>
  );
}
