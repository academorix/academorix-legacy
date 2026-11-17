import { useFamily, useTenantContext } from "@academorix/api/react";

import { useSignedIn } from "@/lib/session";

import { passFacts, type PassFacts } from "./pass-model";

/**
 * The academy's name as the session has it, for the pass face. The tenant read first (it is the
 * fresh one), else the membership row the session already holds; never a typed name.
 */
export function usePassAcademyName(): string {
  const { me } = useSignedIn();
  const tenant = useTenantContext();
  const membership = me.memberships.find((m) => m.tenant.id === me.activeTenantId);
  return tenant.data?.tenant.name ?? membership?.tenant.name ?? "";
}

/**
 * The five facts a pass shows for one child: first name, drawn character, programme, valid-until
 * (the membership's period end from the family overview, when the caller can read it) and the
 * academy. The server's pass has no valid-until of its own yet (a gap), so this is what the app
 * knows; the date is left out, never invented, when the family read has no membership for the child.
 */
export function usePassFacts(child: {
  id: string;
  firstName: string;
  avatar?: unknown;
  sportKey: string | null;
}): PassFacts {
  const academyName = usePassAcademyName();
  const family = useFamily();
  const validUntil =
    family.data?.children.find((c) => c.athlete.id === child.id)?.membership?.currentPeriodEnd ??
    null;
  return passFacts({
    athlete: { id: child.id, firstName: child.firstName, avatar: child.avatar },
    sportKey: child.sportKey,
    academyName,
    validUntil,
  });
}
