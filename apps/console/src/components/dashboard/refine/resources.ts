import type { ResourceProps } from "@refinedev/core";

import { NAV_ITEMS, type ModuleId, type NavStatus } from "../nav";

/*
 * Refine resources, generated from the console IA in nav.ts — one resource per nav item
 * (so breadcrumbs, `useCan` and `useResourceParams` know every page), plus the routes
 * that exist for create / show / edit. `name` is the data resource the provider serves;
 * `identifier` is the nav id, so two pages over one dataset (Staff and Coaches) stay
 * distinct.
 */

export interface ConsoleResourceMeta {
  label: string;
  module: ModuleId;
  status: NavStatus;
  /** Nav group id, or null for a top-level link. */
  parent?: string;
  /** Hidden from menus (a child dataset such as a season's windows). */
  hide?: boolean;
  [key: string]: unknown;
}

interface Routes {
  name?: string;
  create?: string;
  show?: string;
  edit?: string;
}

const D = "";

/** Nav id → data resource name and the routes that exist beyond the list page. */
const ROUTES: Readonly<Record<string, Routes>> = {
  structure: {
    name: "branches",
    create: `${D}/structure/branches/new`,
    show: `${D}/structure/branches/:id`,
    edit: `${D}/structure/branches/:id/edit`,
  },
  seasons: { create: `${D}/seasons/new`, show: `${D}/seasons/:id` },
  sports: { edit: `${D}/settings/sports/:id` },
  athletes: { create: `${D}/athletes/new` },
  coaches: { name: "staff" },
  calendar: { name: "events" },
  // Commerce — resource names match the access-control policies.
  orders: { create: `${D}/orders/new`, show: `${D}/orders/:id` },
  "commerce-refunds": { create: `${D}/refunds/new` },
  disputes: { show: `${D}/disputes/:id` },
  cases: { create: `${D}/cases/new`, show: `${D}/cases/:id` },
  wallets: { create: `${D}/wallets/adjust` },
  discounts: { create: `${D}/discounts/new`, edit: `${D}/discounts/:id` },
  "payment-plans": { create: `${D}/payment-plans/new` },
  // Finance ops
  expenses: { create: `${D}/finance/expenses/new`, show: `${D}/finance/expenses/:id` },
  payroll: {
    create: `${D}/finance/payroll/new`,
    show: `${D}/finance/payroll/runs/:id`,
    edit: `${D}/finance/payroll/profiles/:id`,
  },
};

const fromNav: ResourceProps[] = NAV_ITEMS.map((item) => {
  const r = ROUTES[item.id] ?? {};
  return {
    name: r.name ?? item.id,
    identifier: item.id,
    list: item.href,
    ...(r.create ? { create: r.create } : {}),
    ...(r.show ? { show: r.show } : {}),
    ...(r.edit ? { edit: r.edit } : {}),
    meta: {
      label: item.label,
      module: item.module,
      status: item.status,
      ...(item.group ? { parent: item.group } : {}),
    } satisfies ConsoleResourceMeta,
  };
});

/** Datasets with no nav entry of their own. */
const hidden: ResourceProps[] = [
  {
    name: "registration-windows",
    create: `${D}/seasons/:seasonId/windows/new`,
    edit: `${D}/seasons/:seasonId/windows/:id`,
    meta: {
      label: "Registration windows", // i18n-ignore: hidden resource, never shown
      module: "M1",
      status: "live",
      parent: "seasons",
      hide: true,
    },
  },
  {
    name: "age-rules",
    create: `${D}/seasons/:seasonId/age-rules/new`,
    edit: `${D}/seasons/:seasonId/age-rules/:id`,
    meta: {
      label: "Age rules", // i18n-ignore: hidden resource, never shown
      module: "M1",
      status: "live",
      parent: "seasons",
      hide: true,
    },
  },
];

export const CONSOLE_RESOURCES: readonly ResourceProps[] = [...fromNav, ...hidden];
