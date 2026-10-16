/**
 * Figentra file contract:
 * Purpose: prove the contact pipeline: header mapping, E.164, email checks, duplicate merge, opt-outs and
 *          segment keys. Fake records only (example.com, +971 50 000 00xx); never a real contact.
 * Scope: tools/outreach
 * Owner: test-engineer
 * Secrets: forbidden
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clean,
  mapHeaders,
  normaliseConsent,
  normaliseEmail,
  normalisePhone,
  normaliseRole,
  parseCsv,
  segmentKey,
} from "../contacts.ts";

const CSV = [
  "Full Name,Position,Club,City,Country,E-mail,Mobile,Lang,Lead Source,Opt-in,Comments,Shoe size",
  'Test Owner,Academy Owner,"Example Academy, Dubai",Dubai,UAE,owner1@example.com,050 000 0001,English,event,yes,"said ""call me""",42',
  "Test Coach,Head Coach,Example FC,Riyadh,KSA,coach1@example.com,0500000002,Arabic,list,,,",
  "Dup Owner,owner,Example Academy,Dubai,,OWNER1@example.com,,en,event,existing,,",
  "Phone Dup,coach,Other,Manama,Bahrain,other@example.com,+971 50 000 0001,en,list,none,,",
  "Bad Data,,,,,not-an-email,12345,,,,,",
  "Bahraini Coach,trainer,BH Academy,Manama,,bh@example.com,00973 3000 0003,ar,list,opt_in,,",
].join("\r\n");

test("parseCsv handles quotes, doubled quotes and CRLF", () => {
  const rows = parseCsv('a,"b, c","d ""e"""\r\n1,2,3\n');
  assert.deepEqual(rows, [
    ["a", "b, c", 'd "e"'],
    ["1", "2", "3"],
  ]);
  assert.throws(() => parseCsv('a,"open'));
});

test("mapHeaders maps common variants and ignores unknown columns", () => {
  const { mapping, index } = mapHeaders(["Full Name", "E-mail", "WhatsApp Number", "Shoe size"]);
  assert.deepEqual(
    mapping.map((m) => m.field),
    ["name", "email", "phone", null],
  );
  assert.equal(index.phone, 2);
});

test("normalisePhone returns E.164 for UAE, KSA and Bahrain", () => {
  assert.equal(normalisePhone("050 000 0001", "AE"), "+971500000001");
  assert.equal(normalisePhone("0500000002", "SA"), "+966500000002");
  assert.equal(normalisePhone("3000 0003", "BH"), "+97330000003");
  assert.equal(normalisePhone("00971-50-000-0004", null), "+971500000004");
  assert.equal(normalisePhone("+971 50 000 0005", "SA"), "+971500000005");
  assert.equal(normalisePhone("0500000006", null), null, "a local number needs a country");
  assert.equal(normalisePhone("12345", "AE"), null);
  assert.equal(normalisePhone("+44 20 0000 0000", null), null, "outside the Gulf is not trusted");
});

test("emails, roles and consent normalise", () => {
  assert.equal(normaliseEmail(" Owner1@Example.com "), "owner1@example.com");
  assert.equal(normaliseEmail("not-an-email"), null);
  assert.equal(normaliseRole("Academy Owner / Head Coach"), "owner");
  assert.equal(normaliseRole("Operations Manager"), "manager");
  assert.equal(normaliseRole("Head Coach"), "coach");
  assert.equal(normaliseRole("مدرب"), "coach");
  assert.equal(normaliseRole("parent"), null);
  assert.equal(normaliseConsent("Opt-in"), "opt_in");
  assert.equal(normaliseConsent("existing client"), "existing_relationship");
  assert.equal(normaliseConsent(""), null);
});

test("clean merges duplicates across email and phone, flags gaps and drops opt-outs", () => {
  const { contacts, report } = clean(CSV);
  assert.equal(report.rows, 6);
  assert.equal(report.duplicatesMerged, 2, "same email (case) and same phone");
  assert.equal(report.kept, 4);
  assert.equal(report.emailInvalid, 1);
  assert.equal(report.phoneInvalid, 1);
  assert.equal(report.countryInferredFromPhone, 1, "the Bahraini row has no country column value");
  assert.equal(report.noChannel, 1);
  const owner = contacts[0];
  assert.equal(owner?.academy, "Example Academy, Dubai");
  assert.equal(owner?.notes, 'said "call me"');
  assert.equal(owner?.consent, "opt_in", "the first record wins");
  assert.equal(report.gaps.consent, 2, "the coach and the bad row have none recorded");

  const withOptOut = clean(CSV, new Set(["coach1@example.com", "+97330000003"]));
  assert.equal(withOptOut.report.kept, 2);
  assert.equal(withOptOut.report.optedOutDropped, 2);
});

test("segmentKey: audience × source × country × language × consent, missing consent is none", () => {
  const { contacts } = clean(CSV);
  assert.deepEqual(contacts.map(segmentKey), [
    "owners-other-AE-en-opt_in",
    "coaches-other-SA-ar-none",
    "coaches-unknown-XX-en-none",
    "coaches-other-BH-ar-opt_in",
  ]);
});
