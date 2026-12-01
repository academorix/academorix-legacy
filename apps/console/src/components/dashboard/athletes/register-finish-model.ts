// Academorix file contract:
// Purpose: the Register athlete drawer's "When you finish" aside (RegisterAthlete board): what the last press does, worked out from what the person has entered so far.
// Boundary: pure functions only; the create itself is one atomic `createAthlete` on the server, which invites staff-typed guardians and issues the first invoice when a plan is chosen.
// Runtime: node --test

/** One line of the aside: a catalog key and its values (the screen translates it). */
export interface FinishLine {
  key:
    | "console.athletes.register.finish.registered"
    | "console.athletes.register.finish.registeredInTeam"
    | "console.athletes.register.finish.invites"
    | "console.athletes.register.finish.linked"
    | "console.athletes.register.finish.guardiansLater"
    | "console.athletes.register.finish.invoice"
    | "console.athletes.register.finish.invoicePayerLater"
    | "console.athletes.register.finish.noInvoice";
  values: Record<string, string | number>;
}

export interface FinishInput {
  /** The athlete's name as typed so far; empty: the screen says "The athlete". */
  name: string;
  /** The team they are placed in, or null (registered without a team). */
  teamName: string | null;
  /** Guardians typed in by staff: each gets the family app invitation. */
  newGuardians: number;
  /** Guardians picked from existing family accounts: linked, no new invitation. */
  linkedGuardians: number;
  /** The membership plan's price as written for the person, or null when there is no plan. */
  planPrice: string | null;
  /** The paying guardian's name, or null while none is chosen. */
  payerName: string | null;
}

/**
 * The aside's lines, in the board's order: who is registered (and where), what the guardians
 * get, and where the first invoice goes. Never more than four lines.
 */
export function finishLines(input: FinishInput, nameFallback: string): FinishLine[] {
  const name = input.name.trim() || nameFallback;
  const lines: FinishLine[] = [
    input.teamName
      ? {
          key: "console.athletes.register.finish.registeredInTeam",
          values: { name, team: input.teamName },
        }
      : { key: "console.athletes.register.finish.registered", values: { name } },
  ];
  if (input.newGuardians > 0)
    lines.push({
      key: "console.athletes.register.finish.invites",
      values: { count: input.newGuardians },
    });
  if (input.linkedGuardians > 0)
    lines.push({
      key: "console.athletes.register.finish.linked",
      values: { count: input.linkedGuardians },
    });
  if (input.newGuardians === 0 && input.linkedGuardians === 0)
    lines.push({ key: "console.athletes.register.finish.guardiansLater", values: {} });
  if (input.planPrice === null)
    lines.push({ key: "console.athletes.register.finish.noInvoice", values: {} });
  else if (input.payerName)
    lines.push({
      key: "console.athletes.register.finish.invoice",
      values: { amount: input.planPrice, payer: input.payerName },
    });
  else
    lines.push({
      key: "console.athletes.register.finish.invoicePayerLater",
      values: { amount: input.planPrice },
    });
  return lines;
}
