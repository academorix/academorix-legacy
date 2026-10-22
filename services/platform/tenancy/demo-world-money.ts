import { commerce, finance, frontdesk, settings, tenancy } from "~encore/clients";

import type { DemoAreaSeed, DemoSeedContext } from "./demo-world-context";

/*
 * Demo world — money area (tenancy/demo-run.ts runs it for Elite after platform + operations).
 * Every money fact goes through commerce / finance / front-desk's own endpoints — their
 * permission checks, ledger postings, credit notes, audit and events — as the person who would
 * do it (Karim in finance, Hessa at the desk, Reem for tax settings, Sara paying from her
 * wallet). What only Stripe or the calendar produces uses commerce's private demo writers
 * (commerce/demo-data.ts): never calling Stripe, fake test-mode ids only.
 *
 *   invoices    issued (membership invoices from registration), paid by transfer, paid at the
 *               desk in cash, paid from the wallet (credit_allocations), paid by card (demo
 *               PaymentIntent + Stripe customer) and disputed, voided, overdue (backdated, then
 *               the real dunning sweep → dunning_steps, one late fee → late_fees), on a
 *               3-instalment payment plan
 *   refunds     one small staff refund (processed at once → credit note, back to the wallet),
 *               ONE over the AED 500 approval threshold left pending a second approver
 *   orders      a kit order with WELCOME10 (discount_redemptions), paid at the desk
 *   settings    commerce (refund threshold, terms), ZATCA sandbox profile for the Saudi entity,
 *               Stripe Connect account under review, finance (expense policy, WPS ids)
 *   finance     the dev seed's submitted expense approved and paid (ledger_postings)
 *   front desk  desk settings + walk-in payer (first day-pass sale), a day-pass venue, two
 *               passes (one scanned in), a visitor signed in
 *
 * Each block checks first and uses stable keys (commerce / finance keys are kept in their
 * financial_idempotency tables, so a rerun replays rather than repeats). Amounts are AED fils.
 */

const OWNER = "reem@elite.academy";
const FINANCE = "karim@elite.academy";
const DESK = "hessa@elite.academy";
const GUARDIAN = "sara@elite.academy";
const CO_GUARDIAN = "khalid@elite.academy";

type Caller = { authData: DemoSeedContext["owner"]["authData"] };
interface Payer {
  userId: string;
  name: string;
  children: { id: string; name: string }[];
}

const isoDay = (d: Date, plusDays = 0) =>
  new Date(d.getTime() + plusDays * 86_400_000).toISOString().slice(0, 10);

export const seedMoney: DemoAreaSeed = async (ctx) => {
  const failures: string[] = [];
  const done: string[] = [];
  const block = async (name: string, fn: () => Promise<string | null>) => {
    try {
      const r = await fn();
      if (r) done.push(r);
    } catch (e) {
      failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const root = ctx.rootPath;
  const owner = ctx.as(OWNER, [["owner", root]]);
  const karim = ctx.as(FINANCE, [["finance", root]]);
  const hessa = ctx.as(DESK, [["front_desk", root]]);
  for (const email of [OWNER, FINANCE, DESK, GUARDIAN])
    if (!ctx.userId(email)) failures.push(`no demo user ${email}`);
  if (failures.length) throw new Error(failures.join("; "));

  await block("commerce settings", () => seedCommerceSettings(ctx, owner));
  await block("zatca", () => seedZatca(ctx, owner));
  await block("connect", () => seedConnect(ctx));

  // Payers with children, Sara first, the rest in a stable order (never the co-guardian).
  let payers: Payer[] = [];
  await block("payers", async () => {
    const sara = ctx.userId(GUARDIAN);
    const khalid = ctx.userId(CO_GUARDIAN);
    const all = (await commerce.adminPayers(karim)).payers.filter(
      (p) => p.children.length > 0 && p.userId !== khalid,
    );
    const first = all.find((p) => p.userId === sara);
    payers = [
      ...(first ? [first] : []),
      ...all.filter((p) => p !== first).sort((a, b) => a.name.localeCompare(b.name)),
    ];
    if (payers.length < 8) throw new Error(`only ${payers.length} payers with children`);
    return null;
  });
  if (payers.length >= 8) {
    const inv = invoicing(ctx, karim);
    await block("wallet payment", () => seedWalletPayment(ctx, karim, inv, payers[0]!));
    await block("journey invoices", () => seedJourneyInvoices(inv, payers[0]!));
    await block("transfer + pending refund", () =>
      seedTransferAndRefund(ctx, karim, inv, payers[1]!),
    );
    await block("card + dispute + case", () => seedCardAndDispute(ctx, karim, inv, payers[2]!));
    await block("void", () => seedVoid(ctx, karim, inv, payers[3]!));
    await block("overdue", () => seedOverdue(ctx, owner, inv, payers[4]!));
    await block("payment plan", () => seedPlan(ctx, karim, inv, payers[5]!));
    await block("desk cash + credit note", () =>
      seedDeskCashAndCreditNote(ctx, karim, hessa, payers.slice(6)),
    );
    await block("discount order", () => seedDiscountOrder(ctx, karim, hessa, payers[1]!));
  }
  await block("finance", () => seedFinance(ctx, karim));
  await block("front desk", () => seedFrontDesk(ctx, owner, hessa));

  if (failures.length) throw new Error(failures.join("; "));
  return done.join(", ") || "nothing new";
};

// --- settings ------------------------------------------------------------------------------------

/** Refunds over AED 500 need a second person; invoices due in 14 days; up to 6 instalments. */
async function seedCommerceSettings(ctx: DemoSeedContext, owner: Caller): Promise<string | null> {
  const s = await commerce.commerceSettings(owner);
  if (s.invoiceDueDays === 14 && s.refundApprovalThreshold.amountMinor === 50_000) return null;
  await commerce.updateCommerceSettings(
    {
      idempotencyKey: ctx.key("commerce-settings"),
      patch: {
        refundApprovalThreshold: { amountMinor: 50_000, currency: "AED" },
        invoiceDueDays: 14,
        maxInstalments: 6,
      },
    },
    owner,
  );
  return "commerce settings";
}

/** The Saudi entity's ZATCA profile — sandbox (compliance CSID stage), fictional address. */
async function seedZatca(ctx: DemoSeedContext, owner: Caller): Promise<string | null> {
  const view = await commerce.invoicingSettings(owner);
  const sa = view.entities.find((e) => e.entity.country === "SA" && e.entity.status === "active");
  if (!sa) throw new Error("no Saudi business entity (the platform area creates it)");
  if (sa.zatca) return null;
  await commerce.updateZatcaProfile(
    {
      idempotencyKey: ctx.key("zatca", sa.entity.id),
      entityId: sa.entity.id,
      enabled: true,
      defaultKind: "simplified",
      address: {
        street: "King Fahd Rd",
        buildingNumber: "7421",
        district: "Al Olaya",
        city: "Riyadh",
        postalCode: "12214",
        country: "SA",
        additionalNumber: "3184",
      },
      invoicePrefix: "EAQ",
      onboarding: "compliance_csid",
    },
    owner,
  );
  return "ZATCA sandbox profile";
}

async function seedConnect(ctx: DemoSeedContext): Promise<string | null> {
  const r = await commerce.seedDemoConnectAccount({ tenantId: ctx.tenantId, country: "AE" });
  return r.created ? "Connect account (under review)" : null;
}

// --- invoices ------------------------------------------------------------------------------------

/** One-off invoices by their line description: found if already issued, else issued now. */
function invoicing(ctx: DemoSeedContext, karim: Caller) {
  return async (spec: {
    key: string;
    payer: Payer;
    description: string;
    amountMinor: number;
    dueInDays: number;
    notes?: string;
  }) => {
    // By description across every payer: a rerun finds it even if the payer order shifted.
    const mine = (await commerce.adminInvoices({}, karim)).invoices.find((i) =>
      i.lines.some((l) => l.description === spec.description),
    );
    if (mine) return { invoice: mine, created: false };
    const athlete = spec.payer.children[0]!;
    const invoice = await commerce.issueOneOffInvoice(
      {
        idempotencyKey: ctx.key("invoice", spec.key),
        athleteId: athlete.id,
        payerUserId: spec.payer.userId,
        description: spec.description,
        amountMinor: spec.amountMinor,
        dueOn: isoDay(ctx.now, spec.dueInDays),
        notes: spec.notes ?? null,
      },
      karim,
    );
    return { invoice, created: true };
  };
}
type Invoicing = ReturnType<typeof invoicing>;

/** Goodwill wallet credit for Sara, then the autumn camp paid entirely from her wallet. */
async function seedWalletPayment(
  ctx: DemoSeedContext,
  karim: Caller,
  inv: Invoicing,
  sara: Payer,
): Promise<string | null> {
  const { invoice } = await inv({
    key: "camp",
    payer: sara,
    description: "Autumn holiday camp — 3 days",
    amountMinor: 45_000,
    dueInDays: 10,
  });
  if (invoice.status === "paid") return null;
  await commerce.adjustWallet(
    {
      idempotencyKey: ctx.key("wallet", "goodwill"),
      payerUserId: sara.userId,
      amountMinor: 60_000,
      source: "manual_adjustment",
      reason: "Goodwill credit — pool closed for maintenance",
      expiresOn: null,
    },
    karim,
  );
  await commerce.payWithSplit(
    {
      idempotencyKey: ctx.key("pay-wallet", invoice.id),
      invoiceId: invoice.id,
      walletMinor: invoice.amountDue.amountMinor,
      paymentMethodId: null,
    },
    ctx.as(GUARDIAN, [["guardian", ctx.rootPath]]),
  );
  return "wallet credit + wallet payment";
}

/**
 * Spec 050 Requirement 13.4: Sara (payers[0]) keeps at least two open invoices beside her
 * membership, so the family payment journey has one to pay and one left after a run.
 */
async function seedJourneyInvoices(inv: Invoicing, sara: Payer): Promise<string | null> {
  let n = 0;
  for (const spec of [
    { key: "journey-kit", description: "Training kit — shirt and shorts", amountMinor: 22_000 },
    { key: "journey-tournament", description: "Winter tournament entry", amountMinor: 15_000 },
  ])
    if ((await inv({ ...spec, payer: sara, dueInDays: 14 })).created) n++;
  return n ? `${n} open invoices for Sara` : null;
}

/** A tournament entry paid by bank transfer, then a staff refund over the threshold: pending. */
async function seedTransferAndRefund(
  ctx: DemoSeedContext,
  karim: Caller,
  inv: Invoicing,
  payer: Payer,
): Promise<string | null> {
  const out: string[] = [];
  const { invoice } = await inv({
    key: "tournament",
    payer,
    description: "Dubai Cup tournament entry + team travel",
    amountMinor: 120_000,
    dueInDays: 7,
  });
  if (invoice.status === "issued") {
    await commerce.recordInvoicePayment(
      {
        idempotencyKey: ctx.key("transfer", invoice.id),
        id: invoice.id,
        method: "transfer",
        amountMinor: invoice.amountDue.amountMinor,
        reference: "ENBD TRF 88214",
      },
      karim,
    );
    out.push("transfer payment");
  }
  const refunds = (await commerce.adminRefunds({}, karim)).refunds;
  if (!refunds.some((r) => r.invoiceId === invoice.id && r.status === "pending_approval")) {
    // Over AED 500 → waits for a second person with invoices.refund (four eyes).
    await commerce.issueRefund(
      {
        idempotencyKey: ctx.key("refund-large", invoice.id),
        invoiceId: invoice.id,
        amountMinor: 60_000,
        destination: "wallet",
        reason: "session_cancelled",
        note: "Travel leg cancelled by the organiser — refund the travel share.",
      },
      karim,
    );
    out.push("refund pending approval");
  }
  return out.length ? out.join(", ") : null;
}

/** Private sessions paid by card (demo PaymentIntent), disputed by the bank, and a case. */
async function seedCardAndDispute(
  ctx: DemoSeedContext,
  karim: Caller,
  inv: Invoicing,
  payer: Payer,
): Promise<string | null> {
  const out: string[] = [];
  const { invoice } = await inv({
    key: "private-sessions",
    payer,
    description: "Private coaching — 4 sessions",
    amountMinor: 80_000,
    dueInDays: 7,
  });
  const disputes = (await commerce.adminDisputes(karim)).disputes;
  if (!disputes.some((d) => d.invoiceId === invoice.id)) {
    await commerce.seedDemoCardPayment({
      tenantId: ctx.tenantId,
      invoiceId: invoice.id,
      dispute: true,
    });
    out.push("card payment + dispute");
  }
  const subject = "Card charged for sessions I didn't book";
  const cases = (await commerce.adminCases({}, karim)).cases;
  if (!cases.some((c) => c.subject === subject)) {
    await commerce.createCase(
      {
        idempotencyKey: ctx.key("case", invoice.id),
        payerUserId: payer.userId,
        category: "billing",
        priority: "high",
        subject,
        description:
          "Parent called the desk about the private coaching charge; the bank has opened a chargeback. Attendance shows all 4 sessions taken.",
        athleteId: payer.children[0]!.id,
      },
      karim,
    );
    out.push("case");
  }
  return out.length ? out.join(", ") : null;
}

/** Issued twice by mistake: the duplicate is voided. */
async function seedVoid(
  ctx: DemoSeedContext,
  karim: Caller,
  inv: Invoicing,
  payer: Payer,
): Promise<string | null> {
  const { invoice } = await inv({
    key: "gloves-duplicate",
    payer,
    description: "Goalkeeper gloves (duplicate)",
    amountMinor: 15_000,
    dueInDays: 7,
  });
  if (invoice.status === "void") return null;
  const r = await commerce.voidInvoices(
    {
      idempotencyKey: ctx.key("void", invoice.id),
      invoiceIds: [invoice.id],
      reason: "Issued twice by mistake",
    },
    karim,
  );
  if (r.failed.length) throw new Error(r.failed.map((f) => f.message).join("; "));
  return "1 void invoice";
}

/** A gala entry issued earlier and never paid: backdated, then the real dunning sweep runs. */
async function seedOverdue(
  ctx: DemoSeedContext,
  owner: Caller,
  inv: Invoicing,
  payer: Payer,
): Promise<string | null> {
  const { invoice } = await inv({
    key: "gala",
    payer,
    description: "Inter-academy swim gala entry",
    amountMinor: 25_000,
    dueInDays: 0,
  });
  if (invoice.status !== "issued") return null;
  // An AED 25 late fee after 7 days' grace, so the sweep also issues one fee invoice (late_fees).
  for (const [key, value] of [
    ["invoicing.lateFee.mode", "fixed"],
    ["invoicing.lateFee.amountMinor", 2_500],
    ["invoicing.lateFee.graceDays", 7],
  ] as const)
    await settings.putValue(
      { idempotencyKey: ctx.key(`late-fee:${key}`), scope: "tenant", key, value },
      owner,
    );
  await commerce.backdateDemoInvoice({ tenantId: ctx.tenantId, invoiceId: invoice.id, days: 9 });
  const r = await commerce.runDunning({});
  return `overdue invoice (${r.stepsTaken} dunning steps, ${r.lateFees} late fee)`;
}

/** The squad season fee on a 3-month instalment plan. */
async function seedPlan(
  ctx: DemoSeedContext,
  karim: Caller,
  inv: Invoicing,
  payer: Payer,
): Promise<string | null> {
  const { invoice } = await inv({
    key: "season-fee",
    payer,
    description: "Elite squad season fee (2 terms)",
    amountMinor: 360_000,
    dueInDays: 14,
  });
  const plans = (await commerce.adminPaymentPlans(karim)).plans;
  if (plans.some((p) => p.invoiceId === invoice.id)) return null;
  await commerce.createPaymentPlan(
    {
      idempotencyKey: ctx.key("plan", invoice.id),
      invoiceId: invoice.id,
      count: 3,
      firstDueOn: isoDay(ctx.now, 14),
      interval: "monthly",
      autopay: false,
    },
    karim,
  );
  return "payment plan";
}

/**
 * Hessa takes cash at the desk for an open membership invoice; Karim then refunds AED 50 of it
 * for a cancelled session — under the threshold, so it is processed at once: a credit note and
 * the money back in the family's wallet.
 */
async function seedDeskCashAndCreditNote(
  ctx: DemoSeedContext,
  karim: Caller,
  hessa: Caller,
  candidates: Payer[],
): Promise<string | null> {
  const out: string[] = [];
  const reference = "DESK-R-2041";
  const membershipsOf = async () =>
    (await commerce.adminInvoices({}, karim)).invoices.filter(
      (i) => i.membershipId && candidates.some((p) => p.userId === i.payerUserId),
    );
  let memberships = await membershipsOf();
  // Membership invoices are raised from events: give them a moment to land.
  for (let i = 0; i < 10 && memberships.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 2_000));
    memberships = await membershipsOf();
  }
  const note = "Saturday session cancelled (pitch maintenance).";
  const refunds = (await commerce.adminRefunds({}, karim)).refunds;
  if (refunds.some((r) => r.note === note)) return null;
  // A rerun after the desk payment went through: refund that (first paid) invoice.
  let target = memberships
    .filter((i) => i.status === "paid")
    .sort((a, b) => a.number.localeCompare(b.number))[0];
  const open = memberships
    .filter((i) => i.status === "issued" && i.amountDue.amountMinor > 5_000)
    .sort((a, b) => a.number.localeCompare(b.number))[0];
  if (open) {
    await commerce.recordInvoicePayment(
      {
        idempotencyKey: ctx.key("desk-cash", open.id),
        id: open.id,
        method: "cash",
        amountMinor: open.amountDue.amountMinor,
        reference,
      },
      hessa,
    );
    out.push("desk cash payment");
    target = open;
  }
  if (!target) throw new Error("no open membership invoice to take at the desk");
  await commerce.issueRefund(
    {
      idempotencyKey: ctx.key("refund-small", target.id),
      invoiceId: target.id,
      amountMinor: 5_000,
      destination: "wallet",
      reason: "session_cancelled",
      note,
    },
    karim,
  );
  out.push("refund processed + credit note");
  return out.join(", ");
}

/** A kit order with the WELCOME10 code (dev seed's discount), paid by card terminal at the desk. */
async function seedDiscountOrder(
  ctx: DemoSeedContext,
  karim: Caller,
  hessa: Caller,
  payer: Payer,
): Promise<string | null> {
  const welcome = (await commerce.adminDiscounts(karim)).discounts.find(
    (d) => d.code === "WELCOME10",
  );
  if (!welcome) throw new Error("discount WELCOME10 is missing (commerce's dev seed makes it)");
  if (welcome.redemptions > 0) return null;
  const kit = (await commerce.adminProducts(karim)).products.find(
    (p) => p.kind === "kit" && p.active,
  );
  if (!kit) throw new Error("no kit product (commerce's dev seed makes one)");
  const order = await commerce.createOrderEndpoint(
    {
      idempotencyKey: ctx.key("order", "welcome10"),
      payerUserId: payer.userId,
      lines: [
        {
          productId: kit.id,
          variant: kit.variants[1] ?? kit.variants[0] ?? null,
          athleteId: payer.children[0]!.id,
          quantity: 1,
        },
      ],
      promoCode: "WELCOME10",
      submit: true,
    },
    karim,
  );
  await commerce.recordDeskPayment(
    {
      idempotencyKey: ctx.key("order", "welcome10", "pay"),
      id: order.id,
      method: "card_terminal",
      reference: "POS 004417",
    },
    hessa,
  );
  return "WELCOME10 order paid at the desk";
}

// --- finance -------------------------------------------------------------------------------------

/** Expense policy + WPS employer ids; the dev seed's submitted bill approved and paid. */
async function seedFinance(ctx: DemoSeedContext, karim: Caller): Promise<string | null> {
  const out: string[] = [];
  const s = await finance.financeSettings(karim);
  if (!s.wpsEmployerId) {
    await finance.updateFinanceSettings(
      {
        idempotencyKey: ctx.key("finance-settings"),
        patch: {
          approvalThresholdMinor: 500_000,
          receiptRequiredOverMinor: 25_000,
          wpsEmployerId: "1000123456789",
          wpsEmployerRoutingCode: "302620122",
        },
      },
      karim,
    );
    out.push("finance settings");
  }
  const all = (await finance.expenses({}, karim)).expenses;
  const bill = all.find((e) => e.description === "Training cones and bibs") ?? all[0];
  if (!bill) throw new Error("no expense to approve (tenancy's dev seed submits one)");
  if (bill.status === "submitted") {
    const r = await finance.decideExpenses(
      { idempotencyKey: ctx.key("expense-approve"), ids: [bill.id], approve: true },
      karim,
    );
    if (r.failed.length) throw new Error(r.failed.map((f) => f.message).join("; "));
    out.push("expense approved");
  }
  if (bill.status === "submitted" || bill.status === "approved") {
    const r = await finance.payExpenses(
      { idempotencyKey: ctx.key("expense-pay"), ids: [bill.id] },
      karim,
    );
    if (r.failed.length) throw new Error(r.failed.map((f) => f.message).join("; "));
    out.push("expense paid");
  }
  return out.length ? out.join(", ") : null;
}

// --- front desk ----------------------------------------------------------------------------------

/** A day-pass venue at Marina, two passes sold to walk-ins (one scanned in), a visitor. */
async function seedFrontDesk(
  ctx: DemoSeedContext,
  owner: Caller,
  hessa: Caller,
): Promise<string | null> {
  const out: string[] = [];
  const venueName = "Public swim — 25m pool";
  let venue = (await frontdesk.dayPassVenues({}, hessa)).venues.find((v) => v.name === venueName);
  if (!venue) {
    const s = await tenancy.adminStructure(owner);
    const branch = s.organizations
      .flatMap((o) => o.branches)
      .find((b) => b.branch.sports.includes("swimming"))?.branch;
    if (!branch) throw new Error("no swimming branch");
    venue = await frontdesk.saveDayPassVenue(
      {
        idempotencyKey: ctx.key("day-pass-venue", "pool"),
        branchScopeId: branch.scopeId,
        branchName: branch.name,
        name: venueName,
        dailyCapacity: 30,
        priceMinor: 4_000,
        currency: "AED",
        minUnaccompaniedAge: 14,
      },
      hessa,
    );
    out.push("day-pass venue");
  }
  const day = venue.date;
  let passes = (await frontdesk.dayPasses({ date: day }, hessa)).passes.filter(
    (p) => p.venueId === venue.id,
  );
  if (passes.length === 0) {
    const sale = await frontdesk.sellDayPass(
      {
        idempotencyKey: ctx.key("day-pass", day),
        venueId: venue.id,
        validOn: day,
        holderNames: ["Leila Haddad", "Sami Haddad"],
        payerUserId: null,
      },
      hessa,
    );
    await commerce.recordDeskPayment(
      {
        idempotencyKey: ctx.key("day-pass", day, "pay"),
        id: sale.orderId,
        method: "cash",
        reference: "DESK-R-2042",
      },
      hessa,
    );
    passes = sale.passes;
    out.push("2 day passes");
  }
  const first = passes.find((p) => p.status === "valid");
  if (first && !passes.some((p) => p.status === "used")) {
    await frontdesk.redeemDayPass(
      { idempotencyKey: ctx.key("day-pass-redeem", first.id), passId: first.id },
      hessa,
    );
    out.push("1 pass scanned in");
  }
  const visitorName = "Tariq Mansour";
  const log = await frontdesk.visitorLog({}, hessa);
  if (![...log.onSite, ...log.today, ...log.recent].some((v) => v.name === visitorName)) {
    await frontdesk.checkInVisitor(
      {
        idempotencyKey: ctx.key("visitor", "pool-contractor", day),
        name: visitorName,
        company: "Blue Lagoon Pool Services",
        purpose: "contractor",
        hostName: "Facilities manager",
        area: "Plant room (no access to changing rooms)",
        nearMinors: false,
      },
      hessa,
    );
    out.push("visitor signed in");
  }
  return out.length ? out.join(", ") : null;
}
