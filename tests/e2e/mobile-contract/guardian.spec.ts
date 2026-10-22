import { expect, test } from "@playwright/test";

import { asRecord } from "../api/support/api-client";
import { athleteReads, list, MOBILE, mobileSignIn, read, sharedReads } from "./support";

/** Invoice states the family can still pay (`InvoiceStatus` in @academorix/domain). */
const OPEN = new Set(["issued", "partially_paid", "overdue"]);

/*
 * Spec 050 task 10.2 — Sara (guardian): the reads behind the pilot family routes (`/`,
 * `/family`, `/family/family`, `/family/payments`, `/family/progress`, `/family/schedule`,
 * `/invoices/[id]`, `/safety`, `/safety/code`, `/safety/pickup/[athleteId]`) answer 200 and fit
 * their types, and the journey seed (row 4.27) gives J1 / J2 / E1 their data.
 */
test("Sara: family routes read and fit, with the J1 / J2 seed", async () => {
  const { client } = await mobileSignIn(MOBILE.sara);
  await sharedReads(client);

  const family = await read(client, "GET /people/family");
  const children = list(family.children).map((c) => String(asRecord(c.athlete).id));
  expect(children.length, "seed: Sara has two children (Adam, Layla)").toBeGreaterThanOrEqual(2);

  await read(client, "GET /people/family/enrollment");
  const safety = await read(client, "GET /safety/family");
  expect(
    list(safety.children).length,
    "seed: /safety lists Sara's children",
  ).toBeGreaterThanOrEqual(2);

  for (const route of ["GET /commerce/cases", "GET /commerce/orders", "GET /commerce/wallet"])
    await read(client, route);
  const invoices = list((await read(client, "GET /commerce/family/invoices")).invoices);
  const open = invoices.filter((i) => OPEN.has(String(i.status)));
  expect(open.length, "seed: Sara has two open invoices (J1, E1)").toBeGreaterThanOrEqual(2);
  await read(client, "GET /commerce/family/invoices/:id", { id: String(open[0]?.id) });

  for (const athleteId of children) {
    await athleteReads(client, athleteId);
    await read(client, "GET /safety/pickup-overview/:athleteId", { athleteId });
  }
});
