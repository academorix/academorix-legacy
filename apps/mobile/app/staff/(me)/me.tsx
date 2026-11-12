import { DeskPersonalGate } from "@/components/staff/desk-personal-gate";
import { MeScreen } from "@/components/shared/me-screen";

// On a shared desk (row 4.40) Me needs a fresh Face ID / passcode check first.
export default function StaffMe() {
  return (
    <DeskPersonalGate>
      <MeScreen />
    </DeskPersonalGate>
  );
}
