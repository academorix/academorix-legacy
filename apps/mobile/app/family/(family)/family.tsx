import { Household } from "@/components/family/household";
import { MeScreen } from "@/components/shared/me-screen";

/** Family tab — the household (children, guardians) plus the account, settings and sign out. */
export default function FamilyTab() {
  return <MeScreen household={<Household />} />;
}
