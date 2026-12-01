/**
 * @file requirements-page.tsx
 * @description Purpose: Settings, Requirements: the requirements centre, the documents asked for, and their single-item drawers.
 * Boundary: composes the centre, the documents card and the drawers; reads nothing itself.
 * Runtime: console (React).
 * Governing contract: ACA-2585 (requirements centre), ACA-2444 (documents), ACA-2881 (safeguarding lead drawer).
 */
import { Outlet, useSearchParams } from "react-router";

import { useI18n } from "@/components/i18n/i18n";

import { SettingsPage } from "../settings/kit";
import { RequirementDocumentsCard } from "./requirement-documents";
import { RequirementsCentre } from "./requirements-centre";
import { DOCUMENTS_ANCHOR, ITEM_PARAM, LEAD_ITEM } from "./requirements-centre-model";
import { SafeguardingLeadDrawer } from "./safeguarding-lead-drawer";

/*
 * Settings, Requirements (R1-45, ui.md 5f; ACA-2585): what each app needs before the academy goes
 * live, as the approved board's A1 checklist. Two server sources: the requirements centre (`GET
 * /tenancy/requirements`: the agreements, each accepted on its own, the named people and the
 * verification items, plus the go-live gate), and the documents Stripe, the telecom regulator, the
 * academy's safety duty or Academorix asked for (`GET /verification/requirements`, ACA-2444; owners
 * and admins), each sent from its own drawer (`documents/:id`, the child route drawn through the
 * Outlet). A deep link (`#terms`, `#safeguarding_lead`) opens its item in the centre. Naming the
 * safeguarding lead (ACA-2881) is the board's section C route drawer, opened by the address
 * `?item=safeguarding-lead` (ids only), so a refresh or a shared link reopens it.
 */
export function RequirementsPage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  return (
    <SettingsPage
      description={t("console.setup.requirements.description")}
      title={t("console.setup.requirements.title")}
    >
      <RequirementsCentre />
      <div className="scroll-mt-24 outline-none" id={DOCUMENTS_ANCHOR} tabIndex={-1}>
        <RequirementDocumentsCard />
      </div>
      <Outlet />
      {params.get(ITEM_PARAM) === LEAD_ITEM ? <SafeguardingLeadDrawer /> : null}
    </SettingsPage>
  );
}
