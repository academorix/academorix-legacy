import { DeskPersonalGate } from "@/components/staff/desk-personal-gate";
import { StaffMe } from "@/components/staff/me-staff";

// On a shared desk (row 4.40) Me needs a fresh Face ID / passcode check first.
export default function StaffMePage() {
  return (
    <DeskPersonalGate>
      <StaffMe />
    </DeskPersonalGate>
  );
}
