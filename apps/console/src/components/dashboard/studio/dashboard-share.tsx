import { Eye } from "@gravity-ui/icons";
import { Button, Checkbox, Modal } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/platform/notice";
import { useT } from "@/lib/i18n";

import {
  DASHBOARD_SHARE_AVAILABLE,
  SHARE_ROLES,
  toggleShareRole,
  type ShareRole,
} from "./dashboard-share-model";

/*
 * "Share by role" (R1-33): choose the roles that get this dashboard's layout, read-only. Built
 * against `DashboardShareStore` (dashboard-share-model.ts). The server has no endpoint for it
 * yet, so the dialog says so and the roles cannot be saved; nothing is stored, nothing pretends
 * to be shared. When it exists the layout travels, never a figure: each widget reads for the
 * viewer, so a shared layout cannot show a number that person may not see.
 */
export function ShareDashboardButton({ dashboardTitle }: { dashboardTitle: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [roles, setRoles] = useState<ShareRole[]>([]);
  return (
    <>
      <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
        <Eye aria-hidden className="size-4" />
        {t("console.studio.shareRole.open")}
      </Button>
      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container size="md">
          <Modal.Dialog>
            <Modal.CloseTrigger aria-label={t("console.studio.shareRole.close")} />
            <Modal.Header>
              <Modal.Heading>
                {t("console.studio.shareRole.title", { name: dashboardTitle })}
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4">
              <p className="type-small text-muted">{t("console.studio.shareRole.body")}</p>
              {DASHBOARD_SHARE_AVAILABLE ? null : (
                <Notice kind="info" title={t("console.studio.shareRole.unavailable.title")}>
                  {t("console.studio.shareRole.unavailable.body")}
                </Notice>
              )}
              <fieldset className="space-y-2" disabled={!DASHBOARD_SHARE_AVAILABLE}>
                <legend className="type-label">{t("console.studio.shareRole.roles")}</legend>
                {SHARE_ROLES.map((role) => (
                  <Checkbox
                    key={role}
                    isDisabled={!DASHBOARD_SHARE_AVAILABLE}
                    isSelected={roles.includes(role)}
                    variant="secondary"
                    onChange={() => setRoles((r) => toggleShareRole(r, role))}
                  >
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                    </Checkbox.Content>
                    <span className="type-small">{t(`console.shell.role.${role}`)}</span>
                  </Checkbox>
                ))}
              </fieldset>
              <p className="type-caption text-muted">{t("console.studio.shareRole.readOnly")}</p>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={() => setOpen(false)}>
                {t("console.studio.shareRole.close")}
              </Button>
              <Button isDisabled={!DASHBOARD_SHARE_AVAILABLE}>
                {t("console.studio.shareRole.save")}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
