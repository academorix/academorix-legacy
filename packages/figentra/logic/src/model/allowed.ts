/*
 * What a screen needs to hide or disable an action and say why: `{ can, reason }`. Persona is
 * presentation (AGENTS.md rule 5): `can` comes from the server's answer or the role matrix the app
 * already holds, never from a rule recomputed here, and the server still authorises every write.
 * This is the one shape, replacing the `Allowed`, `FinanceAllowed` and `DeskAllowed` interfaces.
 */
export interface Allowed {
  can: boolean;
  /** The sentence to show beside a disabled action ("Your role can't ..."); empty when allowed. */
  reason: string;
}

/** `can`, with the reason shown only while it is false. `reason` is already in the reader's language. */
export function allowed(can: boolean, reason: string): Allowed {
  return { can, reason: can ? "" : reason };
}

/** Allowed only when every gate is: the first refused gate gives the reason. */
export function allAllowed(gates: readonly Allowed[]): Allowed {
  const refused = gates.find((g) => !g.can);
  return refused ? allowed(false, refused.reason) : allowed(true, "");
}
