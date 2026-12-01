import type { IncomingMessage, ServerResponse } from "node:http";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { LeadRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  buildTestWorld,
  familyLeadMarketingConsent,
  idem,
  letters,
  type TestWorld,
} from "../../../__tests__/testing";
import { signLeadUnsubscribe, unsubscribeLeadLink } from "../actions/lead-unsubscribe.action";

/*
 * ACA-2199 (one-time links are not consumed by a GET): the CRM marketing email's unsubscribe link. A mail
 * scanner's GET, a second GET and a link preview's HEAD change nothing; only the POST (the page's button, or
 * the `List-Unsubscribe` one-click POST) withdraws the consent. Every other method is refused.
 */

function call(method: string, url: string) {
  const req = Object.assign((async function* () {})(), {
    method,
    url,
    headers: { host: "api.test" },
  }) as unknown as IncomingMessage;
  const out = { status: 0, body: "" };
  const resp = {
    statusCode: 0,
    setHeader() {
      return resp;
    },
    end(body?: string) {
      out.status = resp.statusCode;
      out.body = body ?? "";
    },
  } as unknown as ServerResponse & { statusCode: number };
  return { run: () => unsubscribeLeadLink(req, resp), out };
}

let W: TestWorld;
let leadId: string;
const consent = async () =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
    const l = await em.findOne(LeadRow, { id: leadId as never }, { filters: { scope: false } });
    return l!.consent.marketing;
  });

beforeAll(async () => {
  W = await buildTestWorld("lead-unsub-get");
  const lead = await people.createLead(
    {
      idempotencyKey: idem(),
      source: "walk_in",
      contact: { firstName: "Laila", lastName: `Hamdan${letters(3)}`, email: "laila@example.test" },
      child: { firstName: "Omar", dateOfBirth: "2017-01-01" },
      marketingConsent: false,
    } as never,
    { authData: W.frontDesk },
  );
  leadId = lead.id;
  // ACA-2584 (CTO ruling, FIG-88): the desk used to record this lead's opt-in; staff can't any
  // more, so the opt-in is the family's own web-form tick.
  await familyLeadMarketingConsent(W.tenantId, leadId);
});

describe("CRM lead unsubscribe link (GET|POST /people/leads/unsubscribe/:token)", () => {
  it("GET twice and HEAD leave the consent as it was; one POST withdraws it", async () => {
    const url = `/people/leads/unsubscribe/${signLeadUnsubscribe(W.tenantId, leadId)!}`;
    expect(await consent()).toBe(true);
    for (const method of ["GET", "GET"]) {
      const c = call(method, url);
      await c.run();
      expect(c.out.status).toBe(200);
      expect(c.out.body).toContain(`<form method="post">`);
    }
    for (const method of ["HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      const c = call(method, url);
      await c.run();
      expect(c.out.status).toBe(405);
    }
    expect(await consent()).toBe(true);

    const post = call("POST", url);
    await post.run();
    expect(post.out.status).toBe(200);
    expect(await consent()).toBe(false);
  });
});
