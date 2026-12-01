import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";
import type {
  HireExtraView,
  HirePackageDraft,
  HireQuoteDraft,
  HireQuoteView,
  HireTermsView,
} from "../academy/hire";
import type { HttpRoutes } from "./routes";

/*
 * Venue income (V24): hire terms, the extras catalogue and quotes (services/venue/facilities, `hire-*.ts`) —
 * spread into `HTTP_ROUTES`. Path ids go in the path only; the body is built field by field so nothing else is sent.
 * `HIRE_ROUTE_FITS` below pins, at typecheck, that each contract result fits the wire its endpoint returns.
 */

/** A quote draft as the endpoint takes it (mutable arrays, the same fields). */
const quoteBody = (d: HireQuoteDraft) => ({
  kind: d.kind,
  ...(d.spaceId !== undefined ? { spaceId: d.spaceId } : {}),
  ...(d.start !== undefined ? { start: d.start } : {}),
  ...(d.end !== undefined ? { end: d.end } : {}),
  ...(d.extras ? { extras: d.extras.map((e) => ({ ...e })) } : {}),
  ...(d.lines ? { lines: d.lines.map((l) => ({ ...l })) } : {}),
  ...(d.payToConfirmBps !== undefined ? { payToConfirmBps: d.payToConfirmBps } : {}),
  validUntil: d.validUntil,
  hirerName: d.hirerName,
  ...(d.hirerOrganisation !== undefined ? { hirerOrganisation: d.hirerOrganisation } : {}),
  hirerEmail: d.hirerEmail,
  ...(d.hirerPhone !== undefined ? { hirerPhone: d.hirerPhone } : {}),
  minorsTakePart: d.minorsTakePart,
  ...(d.packageId !== undefined ? { packageId: d.packageId } : {}),
  ...(d.guests !== undefined ? { guests: d.guests } : {}),
});

/** A package draft as the endpoint takes it (mutable arrays, the same fields). */
const packageBody = (d: HirePackageDraft) => ({
  name: d.name,
  kind: d.kind,
  durationMinutes: d.durationMinutes,
  priceMinor: d.priceMinor,
  maxGuests: d.maxGuests,
  ...(d.depositMinor !== undefined ? { depositMinor: d.depositMinor } : {}),
  spaceIds: [...d.spaceIds],
  ...(d.included ? { included: d.included.map((x) => ({ ...x })) } : {}),
});

export const HIRE_ROUTES: HttpRoutes = {
  // --- terms
  hireTerms: {
    service: "facilities",
    endpoint: "GET /facilities/hire/terms",
    impl: (c) => async () => (await c.enc.facilities.hireTerms()).terms as HireTermsView[],
  },
  setHireTerms: {
    service: "facilities",
    endpoint: "PUT /facilities/hire/terms/:spaceId",
    impl: (c) => async (i) =>
      (await c.enc.facilities.setHireTerms(i.spaceId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
        ending: i.ending,
        minMinutes: i.minMinutes,
        ...(i.maxMinutes !== undefined ? { maxMinutes: i.maxMinutes } : {}),
        leadMinHours: i.leadMinHours,
        leadMaxDays: i.leadMaxDays,
      })) as HireTermsView,
  },
  setHireTermsOff: {
    service: "facilities",
    endpoint: "PUT /facilities/hire/terms/:spaceId/off",
    impl: (c) => async (i) => {
      const out = await c.enc.facilities.setHireTermsOff(i.spaceId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
      });
      return { spaceId: out.spaceId, forHire: false as const };
    },
  },

  // --- extras
  hireExtras: {
    service: "facilities",
    endpoint: "GET /facilities/hire/extras",
    impl: (c) => async () => (await c.enc.facilities.hireExtras()).extras as HireExtraView[],
  },
  createHireExtra: {
    service: "facilities",
    endpoint: "POST /facilities/hire/extras",
    impl: (c) => async (i) =>
      (await c.enc.facilities.createHireExtra({
        idempotencyKey: i.idempotencyKey,
        name: i.name,
        kind: i.kind,
        priceMinor: i.priceMinor,
        unit: i.unit,
        spaceIds: [...i.spaceIds],
      })) as HireExtraView,
  },
  updateHireExtra: {
    service: "facilities",
    endpoint: "PUT /facilities/hire/extras/:extraId",
    impl: (c) => async (i) =>
      (await c.enc.facilities.updateHireExtra(i.extraId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
        name: i.name,
        kind: i.kind,
        priceMinor: i.priceMinor,
        unit: i.unit,
        spaceIds: [...i.spaceIds],
      })) as HireExtraView,
  },
  setHireExtraActive: {
    service: "facilities",
    endpoint: "PUT /facilities/hire/extras/:extraId/active",
    impl: (c) => async (i) =>
      (await c.enc.facilities.setHireExtraActive(i.extraId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
        active: i.active,
      })) as HireExtraView,
  },

  // --- quotes (managers only; the hirer's contact is personal data)
  hireQuotes: {
    service: "facilities",
    endpoint: "GET /facilities/hire/quotes",
    impl: (c) => async (q) =>
      (
        await c.enc.facilities.hireQuotes({
          ...(q?.status ? { status: q.status } : {}),
          ...(q?.kind ? { kind: q.kind } : {}),
        })
      ).quotes as HireQuoteView[],
  },
  hireQuote: {
    service: "facilities",
    endpoint: "GET /facilities/hire/quotes/:quoteId",
    impl: (c) => async (quoteId) => (await c.enc.facilities.hireQuote(quoteId)) as HireQuoteView,
  },
  createHireQuote: {
    service: "facilities",
    endpoint: "POST /facilities/hire/quotes",
    impl: (c) => async (i) =>
      (await c.enc.facilities.createHireQuote({
        idempotencyKey: i.idempotencyKey,
        ...quoteBody(i),
      })) as HireQuoteView,
  },
  setHireQuoteStatus: {
    service: "facilities",
    endpoint: "PUT /facilities/hire/quotes/:quoteId/status",
    impl: (c) => async (i) =>
      (await c.enc.facilities.setHireQuoteStatus(i.quoteId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
        to: i.to,
      })) as HireQuoteView,
  },
  replaceHireQuote: {
    service: "facilities",
    endpoint: "POST /facilities/hire/quotes/:quoteId/replace",
    impl: (c) => async (i) =>
      (await c.enc.facilities.replaceHireQuote(i.quoteId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
        ...quoteBody(i),
      })) as HireQuoteView,
  },

  // --- events and parties packages (ACA-1498)
  hirePackages: {
    service: "facilities",
    endpoint: "GET /facilities/hire/packages",
    impl: (c) => async () => (await c.enc.facilities.hirePackages()).packages,
  },
  createHirePackage: {
    service: "facilities",
    endpoint: "POST /facilities/hire/packages",
    impl: (c) => async (i) =>
      c.enc.facilities.createHirePackage({
        idempotencyKey: i.idempotencyKey,
        ...packageBody(i),
      }),
  },
  updateHirePackage: {
    service: "facilities",
    endpoint: "PUT /facilities/hire/packages/:packageId",
    impl: (c) => async (i) =>
      c.enc.facilities.updateHirePackage(i.packageId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
        ...packageBody(i),
      }),
  },
  setHirePackageActive: {
    service: "facilities",
    endpoint: "PUT /facilities/hire/packages/:packageId/active",
    impl: (c) => async (i) =>
      c.enc.facilities.setHirePackageActive(i.packageId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
        active: i.active,
      }),
  },
  approvePackageQuote: {
    service: "facilities",
    endpoint: "POST /facilities/hire/quotes/:quoteId/approve",
    impl: (c) => async (i) =>
      c.enc.facilities.approvePackageQuote(i.quoteId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
      }),
  },
  sendPackagePayLink: {
    service: "facilities",
    endpoint: "POST /facilities/hire/quotes/:quoteId/pay-link",
    impl: (c) => async (i) =>
      c.enc.facilities.sendPackagePayLink(i.quoteId, {
        idempotencyKey: i.idempotencyKey,
        ...(i.acknowledgeWarnings !== undefined
          ? { acknowledgeWarnings: i.acknowledgeWarnings }
          : {}),
      }),
  },
  withdrawPackagePayLink: {
    service: "facilities",
    endpoint: "POST /facilities/hire/quotes/:quoteId/pay-link/withdraw",
    impl: (c) => async (i) =>
      c.enc.facilities.withdrawPackagePayLink(i.quoteId, {
        idempotencyKey: i.idempotencyKey,
        reason: i.reason,
      }),
  },
};

// --- type-level drift check (as `routes.fit.ts`): each contract result fits its wire, field for field --------------

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;
type Fits<C, W> = [Writable<C>] extends [W] ? true : false;
type Out<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;
type Wire<M extends keyof Client["facilities"]> = Client["facilities"][M] extends (
  ...a: never[]
) => Promise<infer R>
  ? R
  : never;
type ElementOf<T> = T extends readonly (infer U)[] ? U : never;
const fits = <T extends true>(v: T) => v;

export const HIRE_ROUTE_FITS = {
  hireTerms: fits<Fits<ElementOf<Out<"hireTerms">>, Wire<"hireTerms">["terms"][number]>>(true),
  setHireTerms: fits<Fits<Out<"setHireTerms">, Wire<"setHireTerms">>>(true),
  setHireTermsOff: fits<Fits<Out<"setHireTermsOff">, Wire<"setHireTermsOff">>>(true),
  hireExtras: fits<Fits<ElementOf<Out<"hireExtras">>, Wire<"hireExtras">["extras"][number]>>(true),
  createHireExtra: fits<Fits<Out<"createHireExtra">, Wire<"createHireExtra">>>(true),
  updateHireExtra: fits<Fits<Out<"updateHireExtra">, Wire<"updateHireExtra">>>(true),
  setHireExtraActive: fits<Fits<Out<"setHireExtraActive">, Wire<"setHireExtraActive">>>(true),
  hireQuotes: fits<Fits<ElementOf<Out<"hireQuotes">>, Wire<"hireQuotes">["quotes"][number]>>(true),
  hireQuote: fits<Fits<Out<"hireQuote">, Wire<"hireQuote">>>(true),
  createHireQuote: fits<Fits<Out<"createHireQuote">, Wire<"createHireQuote">>>(true),
  setHireQuoteStatus: fits<Fits<Out<"setHireQuoteStatus">, Wire<"setHireQuoteStatus">>>(true),
  replaceHireQuote: fits<Fits<Out<"replaceHireQuote">, Wire<"replaceHireQuote">>>(true),
  hirePackages:
    fits<Fits<ElementOf<Out<"hirePackages">>, Wire<"hirePackages">["packages"][number]>>(true),
  createHirePackage: fits<Fits<Out<"createHirePackage">, Wire<"createHirePackage">>>(true),
  updateHirePackage: fits<Fits<Out<"updateHirePackage">, Wire<"updateHirePackage">>>(true),
  setHirePackageActive: fits<Fits<Out<"setHirePackageActive">, Wire<"setHirePackageActive">>>(true),
  approvePackageQuote: fits<Fits<Out<"approvePackageQuote">, Wire<"approvePackageQuote">>>(true),
  sendPackagePayLink: fits<Fits<Out<"sendPackagePayLink">, Wire<"sendPackagePayLink">>>(true),
  withdrawPackagePayLink:
    fits<Fits<Out<"withdrawPackagePayLink">, Wire<"withdrawPackagePayLink">>>(true),
} as const;
