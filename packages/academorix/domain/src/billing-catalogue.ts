import { ACADEMY_PLAN_IDS, type AcademyPlanId } from "./academy-plans";
import { FOUNDING_OFFERS, type FoundingOffer } from "./founding-offers";
import { PRICE_BOOK_VERSIONS, type PlanPriceList, type PriceBookVersion } from "./price-books";
import {
  CODE_CATALOGUE_BOOK,
  type CatalogueBook,
  type CatalogueCurrency,
} from "./pricing-catalogue";

/*
 * What billing reads (ACA-1543, move 1). Billing never reads the stored catalogue directly: it reads
 * a `BillingCatalogue`, made here from the approved versions of the stored catalogue (`website`
 * service) laid over the code's own price books, founding offers and trial. The code stays the seed
 * and the fallback: with no stored version, an unreadable one, or the flag off, `CODE_BILLING_CATALOGUE`
 * is what is charged, exactly as before.
 *
 * Grandfathering stays intact. A subscription pins (book, version, currency); the code's versions keep
 * their numbers and a stored version never rewrites one. A stored version whose plan prices differ
 * from the version before it becomes a NEW price-book version numbered `CATALOGUE_PRICE_BOOK_BASE +
 * its catalogue version`, effective on its own date; one whose prices are the same adds nothing, so
 * pins do not move when only words, allowances or add-ons changed.
 *
 * What the catalogue holds is the Gulf (`high`) book's AED, SAR and USD plan prices. QAR follows AED
 * where the book it follows has the same digits (owner decision D11); KWD, BHD, OMR, EGP and the
 * `low` book's USD are still authored in the code and are carried over unchanged.
 */

/** Added to a stored catalogue version to number the price-book version it derives. */
export const CATALOGUE_PRICE_BOOK_BASE = 100;

/** The currencies the catalogue prices; each is a `high` book currency. */
const CATALOGUE_BOOK_CURRENCIES: readonly CatalogueCurrency[] = ["AED", "SAR", "USD"];

/** A currency that takes its list from another while the two are equal in the version before. */
const FOLLOWS: Readonly<Record<string, CatalogueCurrency>> = { QAR: "AED" };

/** The calendar day in Dubai (UTC+4, no daylight saving) of an instant: where a price change is dated. */
const dubaiDay = (iso: string): string =>
  new Date(new Date(iso).getTime() + 4 * 3_600_000).toISOString().slice(0, 10);

/** One approved, scheduled version of the stored catalogue. */
export interface StoredCatalogueVersion {
  version: number;
  /** ISO instant from which the version is in force. */
  effectiveAt: string;
  book: CatalogueBook;
}

export interface BillingCatalogue {
  /** "code" = no stored version applies; "record" = at least one stored version is laid over the code. */
  source: "code" | "record";
  /** The code's price-book versions, then one per stored version that changed a plan price. */
  versions: readonly PriceBookVersion[];
  /** The code's offers, each replaced by the stored one of the same key in force `at`. */
  foundingOffers: Readonly<Record<string, FoundingOffer>>;
  trial: { days: number; plan: AcademyPlanId };
  /** Stored versions that could not be laid over, with the reason (the caller logs these). */
  skipped: readonly { version: number; reason: string }[];
}

export const CODE_BILLING_CATALOGUE: BillingCatalogue = {
  source: "code",
  versions: PRICE_BOOK_VERSIONS,
  foundingOffers: FOUNDING_OFFERS,
  trial: { days: CODE_CATALOGUE_BOOK.trial.days, plan: CODE_CATALOGUE_BOOK.trial.plan },
  skipped: [],
};

/** `prev` with the catalogue's plan prices laid over its `high` book; null when nothing changed. */
function overlay(
  prev: PriceBookVersion,
  book: CatalogueBook,
  version: number,
  effectiveFrom: string,
): PriceBookVersion | null {
  const high = prev.books.high;
  const next: Record<string, PlanPriceList> = { ...high };
  const changed: Record<string, AcademyPlanId[]> = {};
  const set = (currency: string, list: PlanPriceList, plans: AcademyPlanId[]): void => {
    if (plans.length === 0) return;
    next[currency] = list;
    changed[currency] = plans;
  };
  for (const currency of CATALOGUE_BOOK_CURRENCIES) {
    const before = high[currency];
    if (!before) continue;
    const list: Partial<Record<AcademyPlanId, number>> = { ...before };
    const plans: AcademyPlanId[] = [];
    for (const plan of ACADEMY_PLAN_IDS) {
      const amount = book.plans[plan].monthly[currency];
      if (before[plan] !== amount) plans.push(plan);
      list[plan] = amount;
    }
    set(currency, list, plans);
  }
  for (const [follower, leader] of Object.entries(FOLLOWS)) {
    const before = high[follower];
    const lead = high[leader];
    if (!before || !lead) continue;
    const list: Partial<Record<AcademyPlanId, number>> = { ...before };
    const plans: AcademyPlanId[] = [];
    for (const plan of ACADEMY_PLAN_IDS) {
      if (before[plan] !== lead[plan]) continue; // authored apart in the code: stays as it is
      const amount = book.plans[plan].monthly[leader];
      if (before[plan] !== amount) plans.push(plan);
      list[plan] = amount;
    }
    set(follower, list, plans);
  }
  if (Object.keys(changed).length === 0) return null;
  // An owner-set yearly price is dropped for a plan whose monthly price moved (the rule applies).
  const yearly = prev.yearlyPerMonth?.high;
  const keptYearly = yearly
    ? Object.fromEntries(
        Object.entries(yearly).map(([currency, list]) => [
          currency,
          Object.fromEntries(
            Object.entries(list).filter(
              ([plan]) => !changed[currency]?.includes(plan as AcademyPlanId),
            ),
          ),
        ]),
      )
    : undefined;
  return {
    version,
    effectiveFrom,
    books: { ...prev.books, high: next },
    ...(prev.yearlyPerMonth
      ? { yearlyPerMonth: { ...prev.yearlyPerMonth, ...(keptYearly && { high: keptYearly }) } }
      : {}),
    ...(prev.unconfirmed ? { unconfirmed: prev.unconfirmed } : {}),
  };
}

/**
 * The billing catalogue made of the stored versions. Pure: the caller passes the approved, scheduled
 * versions it read and the instant to evaluate at (the offers and the trial are those of the version
 * in force at `at`; price-book versions are all kept, so a pin can still find its own).
 */
export function billingCatalogueFrom(
  stored: readonly StoredCatalogueVersion[],
  at: Date,
): BillingCatalogue {
  const ordered = [...stored].sort(
    (a, b) =>
      new Date(a.effectiveAt).getTime() - new Date(b.effectiveAt).getTime() ||
      a.version - b.version,
  );
  const versions: PriceBookVersion[] = [...PRICE_BOOK_VERSIONS];
  const skipped: { version: number; reason: string }[] = [];
  for (const s of ordered) {
    const prev = versions[versions.length - 1]!;
    const day = dubaiDay(s.effectiveAt);
    if (day < prev.effectiveFrom) {
      // A price-book version must follow the one before it in time, or a quote would pick the wrong one.
      if (overlay(prev, s.book, 0, day)) {
        skipped.push({
          version: s.version,
          reason: `effective ${day}, before the price-book version it follows (${prev.effectiveFrom})`,
        });
      }
      continue;
    }
    const derived = overlay(prev, s.book, CATALOGUE_PRICE_BOOK_BASE + s.version, day);
    if (derived) derived.effectiveAt = new Date(s.effectiveAt).toISOString();
    if (derived) versions.push(derived);
  }
  const inForce = ordered.filter((s) => new Date(s.effectiveAt).getTime() <= at.getTime()).at(-1);
  return {
    source: inForce ? "record" : "code",
    versions,
    // The code's offers stay (an academy that holds one never loses it to a version without it);
    // a stored offer of the same key replaces the code's.
    foundingOffers: { ...FOUNDING_OFFERS, ...inForce?.book.foundingOffers },
    trial: inForce
      ? { days: inForce.book.trial.days, plan: inForce.book.trial.plan }
      : CODE_BILLING_CATALOGUE.trial,
    skipped,
  };
}
