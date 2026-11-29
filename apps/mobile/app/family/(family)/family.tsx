import { FamilyLead, Household } from "@/src/components/family/household";
import { MeScreen } from "@/src/components/shared/me-screen";

/**
 * Family tab — the household (poster, children, guardians, places) first, then the account,
 * settings and sign out (`MeScreen`). The poster and tone pool open the tab; the household follows.
 */
export default function FamilyTab() {
  return <MeScreen lead={<FamilyLead />} household={<Household />} householdFirst />;
}
