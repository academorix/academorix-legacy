/*
 * Roles that get no Academorix AI (plan ai-full-scope §2: "Medical / safeguarding staff — none,
 * stated in the product"). Pure, decided from the caller's own grants on the server (AuthData),
 * never from a client field. A member who also holds any other role (a coach who is on the DSL
 * rota, an owner who is also medical staff) keeps AI through that other role: the AI still never
 * receives medical or safeguarding records (`isDeniedAssistantKind`, the agent's tool list).
 */

/** Medical staff and the designated safeguarding lead (`services/academorix/care/safety` `DSL_ROLE`). */
export const AI_EXCLUDED_ROLES: ReadonlySet<string> = new Set(["medical", "dsl"]);

/** The refusal such a member gets from an AI entry point (minors.ts `assertNotMinorAthlete`). */
export const ROLE_AI_OFF = "Academorix AI is not available for this role";

/** Whether every one of the caller's grants is a role with no AI (and there is at least one). */
export const aiRoleExcluded = (grants: readonly { role?: string | null }[]): boolean =>
  grants.length > 0 && grants.every((g) => !!g.role && AI_EXCLUDED_ROLES.has(g.role));
