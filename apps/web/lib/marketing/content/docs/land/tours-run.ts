/**
 * Documents of the "tours-run" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * Five capability pages at /product/<slug>, one `page` document each (slug `product-<slug>`, served
 * by app/[locale]/product/[slug]): Academorix Pay, Finance, Coaching and player cards, the
 * Academorix app, and Messages and community. Boards: canvas-v21-3 LandModule{Payments,Finance,
 * Coaching,App,Messaging}P1..P3 (+ PhoneP1..P4), redrawn on canvas-v21-4 (landing canvas v43). They
 * use the capability template's section types (`schema/land/modules.ts`) and, where a board draws
 * more, this area's `runHero` (with the "by Academorix" lockup on Pay), `runSplit`, `runFees`,
 * `runList` and `runClosing` (`schema/land/tours-run.ts`).
 *
 * The earlier tour pages of this file moved: /product/schedule and /product/front-desk belong to
 * the "modules" area, and /product/safety and /product/money are redirects (foundation).
 *
 * `anchor` on a section (or a figure) is the topic id in canvas-v21-4/kit/pages.json; the product
 * bar itself is drawn by the shell. Previous / next words come from pages.json too.
 *
 * Numbers are never typed: plan names, the card fee by plan, payroll's included employees, the
 * refund and expense limits and the trial length come from the price book and the domain defaults
 * (`@academorix/domain`), formatted with the shared money formatter from integer minor units.
 */
import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_CURRENCY,
  ADD_ONS,
  TRIAL_DAYS,
  type AcademyPlanId,
} from "../../../plan-facts";
import {
  DEFAULT_EXPENSE_POLICY,
  DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
} from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import { formatPrice } from "../../../prices/money";
import { formatFeeBps } from "../../../prices/percent";
import type { AnyDoc, Cta, PageDoc, ProductShot } from "../../schema";
import { CARD_LABELS, CAST } from "./home";

/* ------------------------------------------------------------------------------------- shared */

const DEMO: Cta = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
const TRIAL: Cta = { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF };
const TRIAL_OUTLINE: Cta = { ...TRIAL, variant: "secondary" };
const FINE = "The trial needs no card. No VAT on Academorix prices.";
const PLATFORM = { label: "Platform overview", href: "/product" };
const PREVIOUS = "Previous";
const NEXT = "Next";
const SAMPLE_NOTE = "An invented academy, sample data";

const aed = (minor: number) => formatPrice({ amountMinor: minor, currency: ACADEMY_PLAN_CURRENCY });

/** The refund amount above which a second person approves (the academy can change it). */
const REFUND_LIMIT = aed(DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR);
/** Expenses: a receipt over this amount, an owner or admin's approval over that one. */
const RECEIPT_OVER = aed(DEFAULT_EXPENSE_POLICY.receiptRequiredOverMinor);
const APPROVAL_OVER = aed(DEFAULT_EXPENSE_POLICY.approvalThresholdMinor);

const PLAN = (id: AcademyPlanId) => ACADEMY_PLANS[id].name;

/** Academorix Pay's fee on a family card payment, from the plan's basis points: "1.5%", "0.75%". */
const payFee = (id: AcademyPlanId) =>
  formatFeeBps(ACADEMY_PLANS[id].payFeeBps, { atLeastOneDecimal: true });

/** Employees included in payroll on a plan (the Payroll and WPS add-on, price book). */
const payrollIncluded = (id: AcademyPlanId) => {
  const on = ADD_ONS.payroll.perPlan[id];
  return on.kind === "included" ? (on.quantity ?? 0) : 0;
};

/** A shot captured from the board (`land-shot.mjs grab … --frame stage tours-run/<name>`). */
function shot(name: string, width: number, height: number, alt: string): ProductShot {
  return { frame: "stage", src: `/shots/tours-run/${name}.webp`, width, height, alt };
}

/** The closing band of a capability page (kit LandCtaBand, pages.json `ctaDefaults.capability`). */
function closing(
  eyebrow: string,
  title: string,
  titleMark: string | undefined,
  lede: string,
  primary: Cta = DEMO,
) {
  return {
    _type: "runClosing" as const,
    _key: "closing",
    eyebrow,
    title,
    titleMark,
    lede,
    primary,
    secondary: TRIAL_OUTLINE,
    fine: FINE,
  };
}

/** Previous / next cards for the sibling pages of a group. */
function siblings(
  group: string,
  prev: { name: string; href: string; brief: string },
  next: { name: string; href: string; brief: string },
) {
  return {
    _type: "moduleSiblings" as const,
    _key: "siblings",
    title: `Keep exploring ${group}`,
    all: PLATFORM,
    prevLabel: PREVIOUS,
    nextLabel: NEXT,
    prev,
    next,
  };
}

const MONEY = "Money and growth";
const COACHING_GROUP = "Coaching and the app";
const SIB = {
  pay: { name: "Academorix Pay", href: "/product/payments", brief: "Memberships and invoices" },
  finance: { name: "Finance", href: "/product/finance", brief: "Payroll, WPS file, expenses" },
  messaging: {
    name: "Messages and community",
    href: "/product/messaging",
    brief: "Guardians copied on threads",
  },
  websites: {
    name: "Academy websites",
    href: "/product/websites",
    brief: "A free site for your academy",
  },
  reports: {
    name: "Reports and dashboards",
    href: "/product/reports",
    brief: "Dashboards for every role",
  },
  shop: {
    name: "Shop",
    href: "/product/shop",
    brief:
      "Sell kit and equipment in the app, on your website and at the desk, from one catalogue and one stock.",
  },
  ai: { name: "Academorix AI", href: "/ai", brief: "Answers with their sources" },
  studio: {
    name: "Coach Studio",
    href: "/product/coach-studio",
    brief: "Drills and session plans",
  },
};

/* ----------------------------------------------------------------------------------- payments */

const PAYMENTS: PageDoc = {
  _type: "page",
  _id: "page.product-payments",
  slug: "product-payments",
  path: "/product/payments",
  title: "Academorix Pay",
  seo: {
    title: "Academorix Pay",
    description:
      "Memberships, session packs and pay as you go on one invoice per family, paid from the phone, with the money going to your own Stripe account.",
  },
  sections: [
    {
      _type: "runHero",
      _key: "hero",
      layout: "split",
      lockup: "pay",
      lockupLabel: "Pay by Academorix",
      title: "Fees paid, not chased",
      titleMark: "not chased",
      markStyle: "slab",
      body: "Month end used to mean WhatsApp reminders and a spreadsheet of who paid. Academorix Pay puts memberships, packs and pay as you go on one invoice per family, which parents settle from their phone, and the money goes to your own Stripe account.",
      ctas: [DEMO, TRIAL],
      chips: ["Membership plans", "Session packs", "Pay as you go"],
      shot: shot(
        "pay-hero",
        1600,
        1320,
        "A parent pays an invoice on a phone while the money-in ledger on the console updates: the Al Zaabi family invoice turns to Paid",
      ),
      phoneShot: shot(
        "pay-hero-phone",
        1050,
        2070,
        "A parent pays an invoice on a phone and the academy ledger shows Paid",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "plans",
      anchor: "fees-and-plans",
      eyebrow: "Overview",
      title: "Three ways to bill, one engine",
      lede: "Some families pay a monthly plan, some buy a pack of sessions, some pay as they go. Academorix Pay bills all three from the same engine, so a family with two children on two models still gets one invoice and one place to pay.",
      figures: [
        {
          title: "Memberships that renew themselves",
          body: "Monthly or termly plans renew on their own, retry a failed card on a schedule and pause while a child is injured or frozen.",
          shot: shot(
            "pay-plans-1",
            1152,
            993,
            "Membership plans for Football U10 Boys, Swim Level 2 and Karate Juniors with their monthly prices, and what happens when a card payment fails",
          ),
        },
        {
          title: "Packs with credits and expiry",
          body: "Families buy a block of sessions. Credits pay after plan sessions, and a credit comes back when they cancel in time.",
          shot: shot(
            "pay-plans-2",
            1152,
            993,
            "Session packs with their credits, validity and the programmes they cover, and how credits are used",
          ),
        },
        {
          title: "Pay as you go, with approval",
          body: "An extra session is billed per session once staff approve it, inside the booking policy for that athlete.",
          shot: shot(
            "pay-plans-3",
            1152,
            993,
            "An extra session request for Adam Clarke that needs approval, with plan sessions and pack credits used and the pay as you go price",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "billing",
      anchor: "family-billing",
      tone: "muted",
      eyebrow: "Invoices and payment links",
      title: "One invoice per family, paid from the phone",
      lede: "Siblings share one invoice with the sibling rule applied, a PDF with VAT lines and a link that opens a pay page. Parents pay by card, Apple Pay or Google Pay, and reminders go out before and after the due date without anyone typing them.",
      layout: "two",
      figures: [
        {
          title: "A family invoice, not four",
          body: "Both children, the sibling discount and the VAT lines on one PDF, with the payment link on it.",
          shot: shot(
            "pay-billing-1",
            1600,
            1469,
            "The family invoice for Fatima Al Zaabi with both children, the sibling rule, the VAT line, a part payment and the amount still to pay",
          ),
          // phones: the card alone with a narrow margin, so it reads larger in one column
          phoneShot: shot(
            "pay-billing-1-phone",
            1600,
            1600,
            "The family invoice for Fatima Al Zaabi with both children, the sibling rule, the VAT line, a part payment and the amount still to pay",
          ),
        },
        {
          title: "A pay page that needs no login",
          body: "Parents open the link, read what they are paying for and pay. The receipt comes back with it.",
          shot: shot(
            "pay-billing-2",
            1600,
            2057,
            "The secure pay page for the invoice with Apple Pay and a card form",
          ),
          // phones: the card alone with a narrow margin, so it reads larger in one column
          phoneShot: shot(
            "pay-billing-2-phone",
            1600,
            2800,
            "The secure pay page for the invoice with Apple Pay and a card form",
          ),
        },
      ],
    },
    {
      _type: "runSplit",
      _key: "fix",
      anchor: "refunds-and-payouts",
      eyebrow: "Part payments, refunds, disputes",
      title: "Put it right where the invoice lives",
      quoteTitle: "The pain.",
      quote:
        "A parent pays half in cash. Another asks for a refund after moving away. A card payment is disputed with four days to answer.",
      quoteStyle: "pain",
      body: "Every fix happens on the invoice itself, with a record of who did it and why, so the books and the family always agree.",
      checks: [
        "Record a part payment and the reminders ask for the rest",
        "Refund to the card or to wallet credit, with a credit note",
        `A second person approves a refund over ${REFUND_LIMIT}`,
        "Answer a dispute with the register as evidence, before the deadline",
      ],
      scene: "bleed",
      guides: true,
      shot: shot(
        "pay-fix",
        1600,
        1169,
        "Issuing a refund of part of a paid invoice to the card or to wallet credit, sent to a second person for approval, and recording a part payment in cash",
      ),
      phoneShot: shot(
        "pay-fix-phone",
        1170,
        2103,
        "Issuing a refund sent for approval, and recording a part payment",
      ),
    },
    {
      _type: "runFees",
      _key: "fees",
      eyebrow: "Fees",
      title: "What a card payment costs you",
      lede: "A small fee on each family card payment, lower on larger plans. It appears on your payout statement line by line, next to Stripe's own processing fee. No VAT is charged on Academorix prices.",
      items: (["starter", "pro", "business", "enterprise"] as const).map((id) => ({
        label: PLAN(id),
        value: payFee(id),
        body: "of each family card payment",
      })),
    },
    {
      _type: "moduleOverview",
      _key: "payouts",
      tone: "muted",
      eyebrow: "Balance and payouts",
      title: "See what reaches your bank, and why",
      lede: "Card payments go to your own Stripe account and on to your bank automatically. Every payout lists its payments, the refunds taken off and the fees, and the balance is checked against Stripe each night.",
      layout: "two",
      figures: [
        {
          title: "Payouts that explain themselves",
          body: "Each payout lists its payments, refunds and fees, so the bank line matches the books.",
          shot: shot(
            "pay-payouts-1",
            1600,
            1091,
            "Balance and payouts: the balance available today, checked against Stripe, and payouts on the way, paid and failed",
          ),
        },
        {
          anchor: "invoices-and-wallet",
          title: "Family wallet credit",
          body: "Refunds to wallet, make-up credit and promotions sit in one balance, used first on the next invoice.",
          shot: shot(
            "pay-payouts-2",
            1600,
            1091,
            "The Al Zaabi family wallet with a refund to wallet, make-up credit and credit used on an invoice",
          ),
        },
      ],
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Built for how you work",
      title: "Everything that touches a family's fees",
      layout: "rows",
      marker: "check",
      groups: [
        {
          title: "Bill the way families pay",
          icon: "receipt",
          items: [
            { text: "Membership plans with renewals and retries" },
            { text: "Freeze and injury pause" },
            { text: "Session packs with credit lots and expiry" },
            { text: "Pay as you go and extra sessions with approval" },
            { text: "Booking policies and entitlements per athlete" },
            { text: "Sibling rule, promotions and promo codes" },
          ],
        },
        {
          title: "Collect without chasing",
          icon: "card",
          items: [
            { text: "One invoice per family, as a PDF with VAT lines" },
            { text: "Payment links and a public invoice pay page" },
            { text: "Reminders and dunning on a schedule" },
            { text: "Late fees" },
            { text: "Part payments recorded by staff" },
            { text: "What families read before they pay" },
          ],
        },
        {
          title: "Put mistakes right",
          icon: "wallet",
          items: [
            { text: "Refunds to the card or to wallet credit" },
            { text: `A second approver over ${REFUND_LIMIT}` },
            { text: "A credit note with each refund" },
            { text: "Disputes with a deadline and evidence" },
            { text: "Family wallet with expiry" },
            { text: "Registers and pickup never blocked by an unpaid invoice" },
          ],
        },
        {
          title: "Get paid, and stay in order",
          icon: "checklist",
          items: [
            { text: "Your own Stripe account, set up in four steps" },
            { text: "Automatic payouts to your bank" },
            { text: "Balance checked against Stripe each night" },
            { text: "Schools: purchase orders and split billing" },
            { text: "E-invoices for Saudi Arabia (ZATCA)", status: "coming" },
            { text: "Tap to Pay on iPhone at the desk" },
          ],
        },
      ],
    },
    {
      _type: "moduleCase",
      _key: "case",
      eyebrow: "Sample",
      eyebrowNote: SAMPLE_NOTE,
      title: "How November closes at Elite Sports Academy",
      sample: "Sample",
      kicker: "Elite Sports Academy",
      kickerNote: "sample",
      caseTitle: "A family of two, one invoice",
      caseStyle: "display",
      body: "Fatima Al Zaabi has two children in two programmes. Mariam, the academy admin, sees one invoice for both, part paid, with the next reminder already written.",
      steps: [
        {
          lead: "The family invoice goes out on the 1st",
          text: "with the sibling rule applied.",
        },
        { lead: "Fatima pays part of it by card", text: "from the link on her phone." },
        {
          lead: "The reminder for the rest is ready for the 17th,",
          text: "and nobody types it.",
        },
        { lead: "The next payout shows", text: "the payment, the fee and the bank line." },
      ],
      shot: shot(
        "pay-case",
        1600,
        1168,
        "The November invoice for the Al Zaabi family, sent, opened, part paid and with a reminder ready, and the payout that carries the payment with its fees",
      ),
    },
    siblings(MONEY, SIB.shop, SIB.finance),
    closing(
      "Academorix Pay",
      "Send the invoice, skip the chasing",
      "skip the chasing",
      "Academorix Pay is on every plan, with card payments switched on for your academy once Stripe approves it. Book a demo and we will walk through one month of fees with you.",
    ),
  ],
};

/* ------------------------------------------------------------------------------------ finance */

const FINANCE: PageDoc = {
  _type: "page",
  _id: "page.product-finance",
  slug: "product-finance",
  path: "/product/finance",
  title: "Finance",
  seo: {
    title: "Finance",
    description:
      "The ledger, expenses, pay runs and exports in one place, worked out from the same invoices and registers you run the academy on, with a WPS salary file for the UAE.",
  },
  sections: [
    {
      _type: "runHero",
      _key: "hero",
      layout: "split",
      eyebrow: "Finance",
      title: "The books, without the spreadsheet",
      titleMark: "spreadsheet",
      markStyle: "slab",
      body: "Payroll in Excel and a WPS file built by hand is how a month end goes wrong. Finance keeps the ledger, expenses, pay runs and exports in one place, worked out from the same invoices and registers you already run the academy on.",
      ctas: [DEMO, TRIAL],
      chips: ["Payroll and WPS", "Ledger", "Budgets"],
      shot: shot(
        "fin-hero",
        1600,
        1278,
        "A November pay run for 14 people with its WPS salary file ready to download, a budget bar showing kit over by AED 90.00, and the ledger journal where debits equal credits",
      ),
      phoneShot: shot(
        "fin-hero-phone",
        1050,
        2106,
        "A November pay run with its WPS salary file ready, and a budget bar showing kit over by AED 90.00",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "month",
      eyebrow: "Overview",
      title: "Know where the month stands",
      lede: "Open Finance and the brief is already written: what came in, what is overdue, what is not due yet and what is left after payroll. Every figure comes from the ledger, so it matches what your accountant sees.",
      figures: [
        {
          title: "A brief before you open a report",
          body: "The Assistant writes the month in plain words, from figures only. No family or child is named.",
          shot: shot(
            "fin-month-1",
            1152,
            1083,
            "The finance overview with the Assistant's brief of the month: collected, overdue, not yet due and left after payroll",
          ),
        },
        {
          title: "Money for sessions not yet used",
          body: "Liability, deferred, recognised and expiring credits, so a pack paid in November is not counted as November revenue.",
          shot: shot(
            "fin-month-2",
            1152,
            1083,
            "Session money split into liability, deferred, recognised and expiring credits",
          ),
        },
        {
          title: "A ledger you can reconcile",
          body: "Every invoice, payment, refund and payout posts to the ledger, and debits equal credits.",
          shot: shot(
            "fin-month-3",
            1152,
            1083,
            "The ledger with invoices, payments, refunds and payouts posted, and debits equal to credits",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "spend",
      anchor: "expenses",
      tone: "muted",
      eyebrow: "Expenses and budgets",
      title: "See the overspend while there is still time",
      lede: "Staff submit bills and claims with a receipt. Over a set amount an owner or admin approves. Budgets by branch and category show an overspend on the 14th, not at month end.",
      layout: "two",
      figures: [
        {
          title: "Expenses with receipts and an approval rule",
          body: `A receipt is required over ${RECEIPT_OVER}, and anything over ${APPROVAL_OVER} goes to an owner or admin.`,
          shot: shot(
            "fin-spend-1",
            1600,
            1173,
            "The expenses list with receipts attached and one waiting for an owner's approval",
          ),
        },
        {
          anchor: "budgets",
          title: "Budgets against the ledger",
          body: "Court hire is over by AED 360.00 with 17 days left, found on the 14th.",
          shot: shot(
            "fin-spend-2",
            1600,
            1173,
            "Budgets by category against the ledger, with court hire over budget with 17 days left in the month",
          ),
        },
      ],
    },
    {
      _type: "runSplit",
      _key: "payroll",
      anchor: "payroll-and-wps",
      eyebrow: "Payroll and WPS",
      title: "Payroll without the spreadsheet",
      quoteTitle: "The pain.",
      quote:
        "Payroll is a spreadsheet, the WPS file is typed by hand and a late change means starting again.",
      quoteStyle: "pain",
      body: "A monthly pay run builds salary, allowances and pay for each delivered session from the pay profile and the registers. Approve it, export the WPS file or a bank sheet, and every person gets a payslip.",
      checks: [
        "Pay for each session comes from the register, split by branch",
        "Payslips for everyone, with their own copy in their account",
        "UAE WPS salary file and a bank transfer sheet",
        "Bank details masked on screen, in full only inside the export",
      ],
      note: `Included on ${PLAN("business")} with ${payrollIncluded("business")} employees and on ${PLAN("enterprise")} with ${payrollIncluded("enterprise")}. As an add-on on ${PLAN("starter")} and ${PLAN("pro")}:`,
      scene: "bleed",
      guides: true,
      shot: shot(
        "fin-payroll",
        1600,
        1409,
        "The November pay run with salary, allowances and session pay for each person, approved, with the WPS salary file and the bank sheet to export and IBANs masked",
      ),
      phoneShot: shot(
        "fin-payroll-phone",
        1170,
        2163,
        "The November pay run approved, with the WPS salary file to export",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "books",
      anchor: "accounting-sync",
      eyebrow: "Hand over the books",
      title: "Give your accountant the ledger, not a screenshot",
      lede: "Export the ledger journal for any period as one row per entry, with references only and no family or child named. Connect an accounting app when you want entries to flow straight across.",
      layout: "two",
      figures: [
        {
          title: "The ledger journal, as a file",
          body: "One row per entry, debits equal credits, a reference on every row and no child's name.",
          shot: shot(
            "fin-books-1",
            1600,
            1173,
            "Exporting the ledger journal for October as a CSV, one row per entry with references only",
          ),
        },
        {
          title: "Accounting apps",
          body: "QuickBooks, Xero and Odoo are on the way. An app that processes data outside the hosting region needs an owner's yes first.",
          status: "coming",
          shot: shot(
            "fin-books-2",
            1600,
            1173,
            "Accounting apps QuickBooks, Xero and Odoo, each marked coming, with the note that an app processing data outside the hosting region needs an owner's yes",
          ),
        },
      ],
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Built for how you work",
      title: "Everything between an invoice and the accountant",
      layout: "rows",
      marker: "check",
      groups: [
        {
          title: "See the month",
          icon: "chartLine",
          items: [
            { text: "Finance overview with the Assistant brief" },
            { text: "Ledger, reconciliation and journal" },
            { text: "Session money: liability, deferred, recognised and expiring" },
            { text: "Session funding report" },
            { text: "Reports in two currencies with frozen rates" },
            { text: "Profit worked out after refunds, expenses and payroll" },
          ],
        },
        {
          title: "Spend with control",
          icon: "receipt",
          items: [
            { text: "Expenses and claims with receipts" },
            { text: `Approval by an owner or admin over ${APPROVAL_OVER}` },
            { text: "Recurring expenses, vendors and categories" },
            { text: "Budgets by branch and category" },
            { text: "VAT to reclaim on approved expenses" },
            { text: "Reimbursements marked paid" },
          ],
        },
        {
          title: "Pay your people",
          icon: "persons",
          items: [
            { text: "Monthly pay runs with approval" },
            { text: "Salary, allowances, session pay and match pay" },
            { text: "Payslips with the branch split" },
            { text: "WPS salary file for the UAE" },
            { text: "Bank transfer sheet" },
            { text: "IBAN and MOL number masked on screen" },
          ],
        },
        {
          title: "Close and hand over",
          icon: "file",
          items: [
            { text: "Ledger journal export" },
            { text: "Tax export" },
            { text: "Exports kept for one day, for the person who made them" },
            { text: "Every export logged with who, what and when" },
            { text: "QuickBooks, Xero and Odoo", status: "coming" },
            { text: "Accountant CSV from the invoice list" },
          ],
        },
      ],
    },
    {
      _type: "moduleCase",
      _key: "case",
      eyebrow: "Sample",
      eyebrowNote: SAMPLE_NOTE,
      title: "How October closes at Elite Sports Academy",
      sample: "Sample",
      kicker: "Elite Sports Academy",
      kickerNote: "sample",
      caseTitle: "A month closed with a file, not a chase",
      caseStyle: "display",
      body: "Mariam, the academy admin, closes October with the books open in front of her. The ledger balances, the exports are logged and the accountant gets one file.",
      steps: [
        {
          lead: "The ledger journal for 1 to 31 October",
          text: "is exported as CSV, with debits equal to credits.",
        },
        {
          lead: "Yusuf, the finance manager,",
          text: "exports the WPS file for the October pay run.",
        },
        {
          lead: "The accountant gets the journal",
          text: "with references only, and no family or child named.",
        },
        { lead: "The export log keeps", text: "who made each file and when." },
      ],
      shot: shot(
        "fin-case",
        1600,
        1248,
        "The export log for October with the ledger journal and the WPS file, who made each one and when",
      ),
    },
    siblings(MONEY, SIB.pay, SIB.messaging),
    closing(
      "Finance",
      "Run payroll, not spreadsheets",
      "not spreadsheets",
      `Finance comes with Academorix, and payroll with WPS is included from ${PLAN("business")}. Book a demo and we will close a sample month with you.`,
    ),
  ],
};

/* ----------------------------------------------------------------------------------- coaching */

/**
 * Layla's card as the coaching scenes draw it: her Gold volleyball card, with the ratings the board's
 * flat card showed (overall 75 against U12), so the holo card that stands in its place says the same
 * (owner, 28 Nov, round 4: no Elite card is added). Every word is the home cast's.
 */
const LAYLA_GOLD = {
  ...CAST.layla,
  values: [
    { key: "serve", value: 72 },
    { key: "reception", value: 75 },
    { key: "setting", value: 80 },
    { key: "attack", value: 78 },
    { key: "block", value: 70 },
    { key: "defense", value: 76 },
  ],
};

const COACHING: PageDoc = {
  _type: "page",
  _id: "page.product-coaching",
  slug: "product-coaching",
  path: "/product/coaching",
  title: "Coaching and player cards",
  seo: {
    title: "Coaching and player cards",
    description:
      "Assessments read against the child's age, goals, gradings and awards, and a player card the family opens on their phone once the coach approves it.",
  },
  sections: [
    {
      _type: "runHero",
      _key: "hero",
      layout: "center",
      eyebrow: "Coaching and player cards",
      title: "Show parents progress, not a feeling",
      titleMark: "progress",
      markStyle: "slab",
      body: "Parents ask how their child is doing, and the honest answer is often a feeling. Academorix gives coaches assessments read against the child's age, goals, gradings and awards, and turns what they approve into a player card the family can open on their phone.",
      ctas: [DEMO, TRIAL],
      shot: shot(
        "coach-hero",
        1600,
        855,
        "Hana's karate belt ladder with her orange belt passed, a swimming card with personal bests, Layla's Gold volleyball card approved by Omar Haddad and a certificate of achievement for Maya",
      ),
      phoneShot: shot(
        "coach-hero-phone",
        1050,
        1503,
        "Layla's Gold volleyball card, approved by the coach",
      ),
      // the app's holo cards where the scene's two flat cards stood (owner, 28 Nov, rounds 2 and 4):
      // Layla's Gold card in front, Lina's swimming lane card behind it (kit/holo-shot)
      holoCards: { cards: [LAYLA_GOLD, CAST.lina], labels: CARD_LABELS },
    },
    {
      _type: "moduleOverview",
      _key: "develop",
      anchor: "development",
      eyebrow: "Overview",
      title: "Assess against the age, then show the family",
      lede: "Test days stop being a sheet of paper. Coaches enter results for a whole team on a phone or at a desk, each result is read against what is expected at that age, and personal bests carry into the next round.",
      figures: [
        {
          anchor: "assessments",
          title: "One round for the whole team",
          body: "Enter results pitch-side for every child, and see each one against what the age expects.",
          shot: shot(
            "coach-assess-1",
            1152,
            1083,
            "Group assessment grid for a swim squad, autumn round: free, kick set, turns and breath control results with a bar against what U10 expects",
          ),
        },
        {
          title: "Goals, nudges and notes",
          body: "A goal for each child, a nudge when it stalls, and notes you choose to share with the family.",
          shot: shot(
            "coach-assess-2",
            1152,
            1083,
            "Lina's goals with progress bars, and a coach note with a switch to share it with the family",
          ),
        },
        {
          title: "Suggestions you approve",
          body: "Test results and wearable data pre-fill a draft. Nothing reaches a family until the coach approves.",
          shot: shot(
            "coach-assess-3",
            1152,
            1083,
            "Two suggestions waiting for approval: sprint results and Footbar top speed raise Zayd's pace, a dribble course best raises Adam's dribbling",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "recognise",
      eyebrow: "Recognition",
      title: "Gradings, awards and certificates that mean something",
      lede: "Recognition is only worth having when it is earned and recorded. Gradings, awards and certificates sit on the same record as the assessments, so a family sees a child's story in one place.",
      figures: [
        {
          anchor: "gradings-and-belts",
          title: "Gradings and belts",
          body: "Record the grading, pass or not yet. The belt and stripes change only when it is passed.",
          shot: shot(
            "coach-recognise-1",
            1152,
            1083,
            "A grading for Karate Juniors: three candidates with their current and next belt, kihon and kata results, and a Record and promote button",
          ),
        },
        {
          anchor: "awards-and-certificates",
          title: "Awards and certificates",
          body: "Issue your own award templates in two taps, with the reason attached and a certificate to print.",
          shot: shot(
            "coach-recognise-2",
            1152,
            1083,
            "Issuing an award: three templates, a reason, and the certificate preview for Maya with a certificate seal",
          ),
        },
        {
          title: "Medals and the trophy shelf",
          body: "Medals and badges collect on a shelf the family keeps.",
          shot: shot(
            "coach-recognise-3",
            1152,
            1083,
            "The trophy shelf: medals for a coach's award, an orange belt, ten appearances and a full term, and a certificate for the Wallet",
          ),
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "card",
      anchor: "player-card",
      tone: "night",
      eyebrow: "Player cards",
      title: "A card that moves when the child does",
      lede: "The old choices are a report that arrives once a term, or a leaderboard that teaches a nine-year-old where she finishes.",
      body: "One card layout for each sport, tiers instead of rankings, and numbers only from the age your academy chooses.",
      checks: [
        "Bronze, Silver, Gold and Elite, set by the child's own ratings",
        "Belt cards, lane cards and ladder cards as well as ratings",
        "Share a card as an image, only after the coach approves",
      ],
      link: { label: "See the card by sport", href: "/sports" },
      scene: "bleed",
      shot: {
        ...shot(
          "coach-card",
          1600,
          1808,
          "Card Studio with the Gold volleyball card for Layla, and two more cards in front of it: a swimming lane card and a karate belt card",
        ),
        theme: "dark",
      },
      phoneShot: {
        ...shot(
          "coach-card-phone",
          1170,
          1803,
          "Card Studio with Layla's Gold volleyball card, a swimming lane card and a karate belt card",
        ),
        theme: "dark",
      },
      // the app's holo cards where the scene's three flat cards stood (owner, 28 Nov, rounds 2 and
      // 4): Layla's Gold card in Card Studio, and a lane card and a belt card in front of it, so the
      // "Belt cards, lane cards and ladder cards" line has its picture (kit/holo-shot)
      holoCards: { cards: [LAYLA_GOLD, CAST.lina, CAST.hana], labels: CARD_LABELS },
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Features",
      title: "Built for how you work",
      lede: "Everything below is part of coaching. Items marked Coming follow the first release.",
      layout: "rows",
      marker: "check",
      groups: [
        {
          title: "Develop and assess",
          icon: "target",
          items: [
            { text: "Test grids with norms for each age" },
            { text: "Personal bests kept for every test" },
            { text: "Group assessment, one round for a team" },
            { text: "Goals and nudges when a goal stalls" },
            { text: "Coach notes, shared or kept private" },
            { text: "Pathways, scouting and prospects" },
            { text: "Match call-up, availability and live scoring" },
            { text: "Competitions, fixtures and standings" },
            { text: "Video analysis and highlight reels" },
          ],
        },
        {
          title: "Recognise and share",
          icon: "medal",
          items: [
            { text: "One card layout for each sport" },
            { text: "Card Studio: style, picture and stats" },
            { text: "Numbers shown only from the academy's age" },
            { text: "Gradings and promotions with belts and stripes" },
            { text: "Awards and certificates from your templates" },
            { text: "Suggestions from tests and Footbar, coach approves" },
            { text: "Medals, badges and the family trophy shelf" },
            { text: "Public certificate check and Wallet certificate" },
            { text: "Media day portraits", status: "coming" },
          ],
        },
      ],
    },
    {
      _type: "moduleCase",
      _key: "case",
      eyebrow: "Sample case",
      sample: "Sample",
      kicker: "Elite Sports Academy, an invented academy",
      caseTitle: "Test day for Level 4 gymnastics",
      caseStyle: "display",
      body: "A coach, a Saturday morning and a squad that rotates through four stations. By Sunday every family has an answer to the question they always ask.",
      steps: [
        {
          lead: "Enter the results",
          text: "Omar types floor, vault, bars and beam results on his phone while the squad rotates through apparatus.",
        },
        {
          lead: "Drafts wait",
          text: "Each child with new results has a draft card. The family sees nothing yet.",
        },
        {
          lead: "Approve, add a sentence",
          text: "He approves the drafts he agrees with, edits one, and writes a line for each family.",
        },
        {
          lead: "The family opens the card",
          text: "Next morning each family has a notification, the updated card and the shared note.",
        },
      ],
      shot: shot(
        "coach-case",
        1600,
        1525,
        "Maya's card on a family phone, with a notification that Omar approved it and a coach note shared",
      ),
    },
    siblings(COACHING_GROUP, SIB.ai, SIB.studio),
    closing(
      "Coaching and player cards",
      "Give every family an answer",
      "an answer",
      "Assessments, gradings, awards and player cards are part of Academorix. Book a demo and we will set up your first test round with you.",
    ),
  ],
};

/* ---------------------------------------------------------------------------------------- app */

const APP: PageDoc = {
  _type: "page",
  _id: "page.product-app",
  slug: "product-app",
  path: "/product/app",
  title: "The Academorix app",
  seo: {
    title: "The Academorix app",
    description:
      "One app for families, coaches and staff: the week, the register, the pass and the pay sheet in one place, in Arabic, English and Russian.",
  },
  sections: [
    {
      _type: "runHero",
      _key: "hero",
      layout: "center",
      eyebrow: "The Academorix app",
      title: "One app instead of five and a clipboard",
      titleMark: "One app",
      markStyle: "slab",
      body: "Families juggle a group chat, a payments page, a calendar and a form for every child, and coaches type attendance on a clipboard. The Academorix app puts the week, the register, the pass and the pay sheet in one place, and opens on your academy.",
      ctas: [
        { label: "Download the app", href: "#download", variant: "primary" },
        { label: "Book a demo", href: DEMO_HREF },
      ],
      stores: [
        {
          platform: "iPhone",
          store: "App Store",
          href: "/download",
          label: "Get the Academorix app for iPhone",
        },
        { platform: "Android", store: "Google Play" },
      ],
      shot: shot(
        "app-hero",
        1600,
        921,
        "The family week in the app for Zayd and Layla with a fee waiting, tonight's training with a Going button and Saturday's away match, between the coach register and an athlete's card",
      ),
      phoneShot: shot(
        "app-hero-phone",
        1050,
        1683,
        "The family week in the app: Zayd and Layla, a fee waiting and tonight's training with a Going button",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "homes",
      eyebrow: "Overview",
      title: "One app, a different home for each person",
      lede: "Sign in once and the app shows what that person needs: the family week, the coach's register, an athlete's card and goals. Staff tools arrive as staff mode, wave by wave.",
      figures: [
        {
          anchor: "families",
          title: "Families: the week",
          body: "Every child's sessions, RSVPs and absence reports in one list, and the pay sheet when something is due.",
          shot: shot(
            "app-roles-1",
            1152,
            1143,
            "The family week for two children, with a fee waiting and a Going button",
          ),
        },
        {
          anchor: "coaches",
          title: "Coaches: the register",
          body: "Mark attendance on the phone, see the medical flag while you are on duty, release a child to a named pickup person.",
          shot: shot(
            "app-roles-2",
            1152,
            1143,
            "The coach register with Present, Late, Absent and Excused marks and a medical flag",
          ),
        },
        {
          anchor: "athletes",
          title: "Athletes: card and goals",
          body: "A card, goals and awards, with numbers shown only from the age your academy chooses.",
          shot: shot("app-roles-3", 1152, 1143, "An athlete's player card in the app"),
        },
      ],
    },
    {
      _type: "runList",
      _key: "staff",
      anchor: "staff-mode",
      eyebrow: "Staff mode",
      title: "Staff mode, one wave at a time",
      lede: "Front desk, duty managers and medical staff get the tools for their role inside the same app, behind the same sign-in. Coaches have the register and the medical flag, and the rest of the working day sits beside them: checklists, the duty rota and stock checks.",
      items: [
        { text: "Coach register with a medical flag" },
        { text: "Opening and closing checklists with photo evidence" },
        { text: "Duty rota with swaps and open shifts" },
        { text: "Inventory and stock checks on the phone" },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "move",
      eyebrow: "On the move",
      title: "Made for car parks and touchlines",
      lede: "The app stays out of the way. A pass in the Wallet, pushes that are worth the buzz, and a queue that holds a coach's changes until the signal is back.",
      figures: [
        {
          title: "A pass in the Wallet",
          body: "A membership and check-in pass for Apple Wallet. Hold the phone near the reader at the gate.",
          shot: shot(
            "app-move-1",
            1152,
            1143,
            "The membership and check-in pass with a code to scan at the gate and an Add to Wallet button",
          ),
        },
        {
          title: "Notifications that matter",
          body: "Training moved, a card approved, a fee due: one push, one tap, and the right screen opens.",
          shot: shot(
            "app-move-2",
            1152,
            1143,
            "The notifications list: training moved, a new card, a fee due, an absence recorded and a message",
          ),
        },
        {
          title: "A queue for the touchline",
          body: "When the signal drops, changes wait on the phone and go in order, with a conflict shown when two phones disagree.",
          shot: shot(
            "app-move-3",
            1152,
            1143,
            "Waiting changes on a coach's phone while offline, with a conflict to resolve",
          ),
        },
      ],
    },
    {
      _type: "moduleSplit",
      _key: "languages",
      tone: "night",
      eyebrow: "Languages",
      title: "Arabic first, not Arabic added",
      lede: "Software that treats Arabic as a translation, with screens that break when the text turns around.",
      body: "Arabic, English and Russian, with the whole layout turning right to left. Each person picks their own language, whatever the academy uses.",
      checks: [
        "Layouts mirror, including arrows, tabs and swipes",
        "Arabic type designed for screens, never squeezed into a Latin face",
        "Dates, times and amounts read correctly in both directions",
      ],
      link: { label: "All the languages", href: "/product" },
      scene: "bleed",
      shot: {
        ...shot(
          "app-languages",
          1600,
          1657,
          "The family week in Arabic, right to left, beside the same screen in English",
        ),
        theme: "dark",
      },
      phoneShot: {
        ...shot(
          "app-languages-phone",
          1170,
          1863,
          "The family week in Arabic beside the same screen in English",
        ),
        theme: "dark",
      },
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Features",
      title: "Built for how you work",
      lede: "One app for every role, in Arabic, English and Russian. The Android app on Google Play is in review.",
      layout: "rows",
      marker: "check",
      groups: [
        {
          title: "For families",
          icon: "home",
          items: [
            { text: "Every child's week in one list" },
            { text: "RSVP and absence report in two taps" },
            { text: "Calendar feeds for the whole family" },
            { text: "Family pay sheet and balance" },
            { text: "Guest invite and free trial sessions" },
            { text: "Private sessions: request, pay, cancel" },
            { text: "A pass in the Wallet" },
            { text: "Push notifications, one tap to the screen" },
            { text: "Community stories and live" },
          ],
        },
        {
          title: "For coaches and staff",
          icon: "stopwatch",
          items: [
            { text: "Register on the phone" },
            { text: "Medical flag while you are on duty" },
            { text: "Pickup release with a one-time code" },
            { text: "Test results and trial attendance pitch-side" },
            { text: "Live scoring on match day" },
            { text: "Footbar connection on the phone" },
            { text: "Staff mode, wave by wave" },
            { text: "Offline queue with conflicts" },
            { text: "Tap to Pay on iPhone" },
          ],
        },
      ],
    },
    {
      _type: "moduleCase",
      _key: "case",
      eyebrow: "Sample case",
      sample: "Sample",
      kicker: "Elite Sports Academy, an invented academy",
      caseTitle: "A Thursday for the Al Zaabi family",
      caseStyle: "display",
      body: "Two children, two parents and one phone each. Here is a day with the app, from the first push to the last receipt.",
      steps: [
        {
          lead: "Morning: a push",
          text: "Training is moved to lanes 4 to 6. Ahmed taps the notification and sees the new time.",
        },
        {
          lead: "Before school: two taps",
          text: "He confirms Zayd is going to swim and tells the coach Layla will miss Saturday's match.",
        },
        {
          lead: "At the gate: the pass",
          text: "Layla holds the phone near the reader. No list, no queue at the desk.",
        },
        {
          lead: "Evening: the pay sheet",
          text: "A fee is waiting. Fatima pays from the same app and the receipt arrives.",
        },
      ],
      shot: shot(
        "app-case",
        1600,
        1467,
        "The notification list on a family phone, with Layla's pass ready at the gate and a receipt for term 2 beside it",
      ),
    },
    {
      _type: "runList",
      _key: "download",
      anchor: "download",
      eyebrow: "Download",
      title: "Get the app on your phone",
      lede: "Families and coaches download the Academorix app and sign in to their academy. It is on the App Store now, and Android on Google Play is in review.",
      stores: [
        {
          platform: "iPhone",
          store: "App Store",
          href: "/download",
          label: "Get the Academorix app for iPhone",
        },
        { platform: "Android", store: "Google Play" },
      ],
      items: [
        { text: "Arabic and English, laid out right to left where it should be" },
        { text: "A membership pass for Apple Wallet, scanned at the gate" },
        { text: "Push notifications that are worth the buzz" },
      ],
    },
    siblings(COACHING_GROUP, SIB.studio, SIB.ai),
    closing(
      "The Academorix app",
      "Put the whole week in a pocket",
      "in a pocket",
      "Families find their academy by name and sign in with a link or a code. Coaches and staff sign in the same way and see their own home.",
      // "Download the app" is this page's one lime action (PAGE-TYPES section 10): the demo steps down.
      { ...DEMO, variant: "secondary" },
    ),
  ],
};

/* ---------------------------------------------------------------------------------- messaging */

const MESSAGING: PageDoc = {
  _type: "page",
  _id: "page.product-messaging",
  slug: "product-messaging",
  path: "/product/messaging",
  title: "Messages and community",
  seo: {
    title: "Messages and community",
    description:
      "One academy inbox for threads, announcements and a members-only community, with a guardian copied on every staff thread with a child under 18.",
  },
  sections: [
    {
      _type: "runHero",
      _key: "hero",
      layout: "split",
      eyebrow: "Messages and community",
      title: "Stop texting children from personal phones",
      titleMark: "personal phones",
      markStyle: "ink",
      body: "Coaches text from their own numbers, families sit in five WhatsApp groups, and nobody can show what was said. Academorix gives the academy one inbox for threads, announcements and a members-only community, and a guardian is copied on every thread with a child under 18.",
      phoneBody:
        "One inbox for threads, announcements and a members-only community. A guardian is copied on every thread with a child under 18.",
      ctas: [DEMO, { label: "See how it works", href: "#messages" }],
      note: "Threads, announcements and the community are live.",
      shot: shot(
        "msg-hero",
        1600,
        1225,
        "A staff thread with the guardian copied, a team announcement being read by 31 of 38, and the same inbox on a phone",
      ),
      phoneShot: shot(
        "msg-hero-phone",
        1050,
        1623,
        "A staff thread on a phone with the guardian copied, and an announcement read by 31 of 38",
      ),
    },
    {
      _type: "moduleOverview",
      _key: "threads",
      anchor: "messages",
      eyebrow: "Overview",
      title: "Threads that protect everyone in them",
      lede: "Direct, group, team and broadcast threads live in the academy inbox, not on anyone's personal phone. A guardian is copied on every staff thread with a child under 18, and messages are kept for safeguarding.",
      figures: [
        {
          title: "A guardian is always copied",
          body: "The rule adds her to the thread and says so, so the child, the coach and the family all know. Nobody at the academy can remove her.",
          shot: shot(
            "msg-threads-1",
            1600,
            1802,
            "Holiday training plan thread: a notice says the guardian is copied",
          ),
        },
        {
          title: "Oversight that leaves a trail",
          body: "Families can report a message. The safeguarding lead reads any thread, and every read is logged with a name, a time and a reason.",
          shot: shot(
            "msg-threads-2",
            1600,
            2265,
            "Safeguarding oversight on a thread: the read is logged with a name and a time",
          ),
        },
        {
          title: "The same thread on the phone",
          body: "Coaches and families answer from the Academorix app, with a push when something new arrives.",
          shot: shot(
            "msg-threads-3",
            1152,
            1803,
            "A staff thread with an athlete under 18 on a phone: the guardian is copied and a notice says so",
          ),
        },
      ],
    },
    {
      _type: "moduleOverview",
      _key: "notices",
      anchor: "announcements",
      eyebrow: "Overview",
      title: "Announcements and notices that arrive",
      lede: "Tell a whole team about a pitch change and see who has read it. Push, email, text and WhatsApp follow each person's own settings, with quiet hours and a weekly digest for families, coaches and owners.",
      figures: [
        {
          title: "Announcements with read receipts",
          body: "Choose an audience, write once, and see who has read it and who has not yet.",
          shot: shot(
            "msg-notices-1",
            1152,
            1143,
            "A new announcement to U10 Boys families with push, email and text chosen",
          ),
        },
        {
          title: "Your wording, in each language",
          body: "Change how any notice reads for push, texts, WhatsApp and the first lines of an email.",
          shot: shot(
            "msg-notices-2",
            1152,
            1143,
            "Notification wording settings with the session moved, session cancelled and payment notices",
          ),
        },
        {
          title: "Your own channels",
          body: "Send texts through your own Unifonic or Twilio account. Connecting is free, and so is your own WhatsApp account.",
          shot: shot(
            "msg-notices-3",
            1152,
            1143,
            "Channel settings with the app, push, email, text messages through Unifonic and WhatsApp",
          ),
        },
      ],
    },
    {
      _type: "runSplit",
      _key: "community",
      anchor: "community",
      eyebrow: "Community",
      title: "A members-only community you can see into",
      quoteTitle: "Parents' groups grow without you",
      quote: "No rules, no moderator, and photos of children shared that nobody agreed to.",
      quoteStyle: "pain",
      body: "Spaces for every team and branch, inside your own academy. Nothing is public, and nothing from an athlete under 18 appears until a moderator approves it.",
      checks: [
        "Spaces for each team, branch and the whole academy",
        "Posts and photos only with the family's yes",
        "A moderation queue with a reason on every item",
        "Stories that last 24 hours, with counts and never names",
      ],
      scene: "bleed",
      shot: shot(
        "msg-community",
        1600,
        1124,
        "The community moderation queue with posts held for child safety, bullying reports and an author under 18, beside a family home with the community strip",
      ),
      phoneShot: shot(
        "msg-community-phone",
        1050,
        1263,
        "The community moderation queue with posts held for review",
      ),
    },
    {
      _type: "runSplit",
      _key: "stories",
      anchor: "stories",
      eyebrow: "Stories",
      title: "Stories from the touchline",
      body: "Coaches share a short story with a team space: a result, a gala, a first dive. Members see it in the community, and the academy moderates it.",
      rows: [
        {
          title: "Saturday: 3 to 1 at home",
          body: "Posted by Omar Haddad in U12 Boys",
          photo: "img-038",
          photoName: "Omar Haddad",
        },
        {
          title: "Gala day, first dive",
          body: "Seen by 24 of 31 members of the space",
          avatars: ["layla", "zayd"],
          tag: "Members only",
        },
        {
          title: "Moderated before it shows",
          body: "A coach or the front desk can hold, hide or remove a story",
          icon: "shield",
        },
      ],
    },
    {
      _type: "runSplit",
      _key: "rules",
      anchor: "safeguarding-rules",
      eyebrow: "Safeguarding rules",
      title: "Rules the academy cannot switch off",
      body: "The protections sit in the product, not in a policy document. They apply to every staff thread with a child, and every read of a reported thread leaves a trail.",
      rows: [
        {
          title: "A guardian is copied",
          body: "Added by the rule on any staff thread with a child under 18, and nobody at the academy can remove her",
        },
        { title: "Staff cannot delete", body: "Families hide a message for themselves only" },
        {
          title: "The safeguarding lead can read a reported thread",
          body: "Every read is logged with a name, a time and a reason",
        },
        {
          title: "Kept 7 years for a minor, 2 years for an adult",
          body: "Previews never show an attachment name",
        },
      ],
    },
    {
      _type: "moduleChecklist",
      _key: "checklist",
      eyebrow: "Features",
      title: "Built for how you work",
      layout: "rows",
      marker: "check",
      groups: [
        {
          title: "Keep children safe",
          icon: "shield",
          items: [
            { text: "A guardian copied on every staff thread with a child under 18" },
            { text: "Staff cannot delete messages; families hide for themselves" },
            { text: "Report a message in two taps" },
            { text: "Safeguarding lead reads any thread, every read logged" },
            { text: "Kept 7 years for a minor, 2 years for an adult" },
            { text: "Previews never show an attachment name" },
          ],
        },
        {
          title: "Reach everyone",
          icon: "megaphone",
          items: [
            { text: "Direct, group, team and broadcast threads" },
            { text: "Announcements to an audience with read receipts" },
            { text: "Push, email, text and WhatsApp with retries" },
            { text: "Quiet hours and digest mode per person" },
            { text: "Weekly digests for families, coaches and owners" },
            { text: "Notice wording per academy and language" },
          ],
        },
        {
          title: "Bring your own channels",
          icon: "key",
          items: [
            { text: "Your own Unifonic account, free to connect" },
            { text: "Your own Twilio account, free to connect" },
            { text: "Your own WhatsApp account, free to connect" },
            { text: "An own WhatsApp number on Academorix's account" },
            { text: "Delivery log with the provider's error" },
            { text: "Texts to people who said yes only" },
          ],
        },
        {
          title: "Community",
          icon: "comments",
          items: [
            { text: "Spaces, posts, polls and events" },
            { text: "Moderation queue with the reason shown" },
            { text: "Stories gone in 24 hours" },
            { text: "Rules per space, set by the academy" },
            { text: "Live streaming control room" },
            { text: "Stories and live on the phone" },
          ],
        },
      ],
    },
    {
      _type: "moduleCase",
      _key: "case",
      eyebrow: "A sample case",
      eyebrowNote: "Elite Sports Academy",
      title: "Saturday's away match, told to every family",
      sample: "Sample",
      kicker: "Elite Sports Academy",
      caseTitle: "One pitch change, 38 families, no personal phones",
      body: "Omar Haddad announces that Thursday's U10 Boys session moves to Pitch 3. Each guardian gets it the way they chose, and Omar sees who has read it before he leaves home.",
      steps: [
        {
          time: "16:58",
          lead: "Announcement sent",
          text: "to U10 Boys families, 38 recipients.",
        },
        {
          time: "17:05",
          lead: "The first guardians read it.",
          text: "Replies arrive in the same thread.",
        },
        {
          time: "18:02",
          lead: "Six families have not yet read it.",
          text: "Omar sends one reminder.",
        },
        {
          time: "07:00",
          lead: "Held for quiet hours:",
          text: "the reminder goes out when they end.",
        },
      ],
      shot: shot(
        "msg-case",
        1600,
        1312,
        "The announcement to U10 Boys families with read receipts, beside a staff thread on a phone where the guardian is copied",
      ),
    },
    siblings(MONEY, SIB.finance, SIB.websites),
    closing(
      "Messages and community",
      "See messages on your own academy",
      undefined,
      "We show you the inbox on a practice academy, set up with your teams, branches and families.",
    ),
  ],
};

export const DOCS: AnyDoc[] = [PAYMENTS, FINANCE, COACHING, APP, MESSAGING];
