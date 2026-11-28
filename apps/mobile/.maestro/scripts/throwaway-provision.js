// ACA-278. Signs up a throwaway family account on STAGING the way an academy does it (there is no
// open self sign-up in the app; sign-up on staging is by invitation): the front desk (Hessa,
// `guardians.manage`) adds a new guardian with a fresh address to one athlete, which creates the
// account (passwordless, unverified) and mails the family invite; then a sign-in link is asked for
// the address exactly as the app asks (no Origin, the app's callback). The address is new on every
// run, on the catch-all e2e inbox domain, so no real person is ever touched.
// Leaves output.throwaway = { email, athleteId, guardianUserId, staffToken }; the cleanup
// (throwaway-cleanup.js, onFlowComplete) removes the link again.
// env: API_URL (staging API origin), STAFF_EMAIL, DEMO_PASSWORD, E2E_INBOX_DOMAIN. Secrets come
// from Infisical /ci and are never logged.
function key() {
  return "e2e-aca278-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}
function post(path, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  return http.post(API_URL + path, { headers: headers, body: JSON.stringify(body) });
}
function fail(step, res) {
  // The status only: a body may echo an address.
  throw new Error(step + " failed (HTTP " + res.status + ")");
}

if (!API_URL || !E2E_INBOX_DOMAIN) throw new Error("API_URL and E2E_INBOX_DOMAIN are required");

// 1. The front desk signs in (bearer session, as the app does).
const staff = post("/auth/sign-in/email", { email: STAFF_EMAIL, password: DEMO_PASSWORD });
if (staff.status !== 200) fail("front-desk sign-in", staff);
const staffBody = json(staff.body);
if (staffBody.twoFactorRedirect)
  throw new Error(
    "the front-desk account asks for a second factor; use a staff account without one",
  );
const staffToken = staffBody.token;
if (!staffToken) throw new Error("front-desk sign-in returned no session token");

// 2. One athlete the front desk can see.
const athletes = http.get(API_URL + "/people/athletes?limit=1", {
  headers: { Authorization: "Bearer " + staffToken },
});
if (athletes.status !== 200) fail("athlete list", athletes);
const first = (json(athletes.body).items || [])[0];
if (!first)
  throw new Error("the front desk sees no athlete on staging (is the demo world seeded?)");
const athleteId = first.athlete.id;

// 3. A new guardian with a fresh address: the account is made and the invite mailed.
const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const email = ("acct-delete-" + stamp + "@" + E2E_INBOX_DOMAIN).toLowerCase();
const link = http.request(API_URL + "/people/athletes/" + athleteId + "/guardians", {
  method: "PUT",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer " + staffToken,
    "Idempotency-Key": key(),
  },
  body: JSON.stringify({
    guardian: { firstName: "Throwaway", lastName: "Deletion Check", email: email },
    relationship: "other",
  }),
});
if (link.status !== 200) fail("adding the throwaway guardian", link);
const guardianUserId = json(link.body).userId;

// 4. A sign-in link for the new address, asked the way the app asks (no Origin, the app callback).
const magic = post("/auth/sign-in/magic-link", {
  email: email,
  callbackURL: "academorix://magic-link",
});
if (magic.status !== 200) fail("asking for the first sign-in link", magic);

output.throwaway = {
  email: email,
  athleteId: athleteId,
  guardianUserId: guardianUserId,
  staffToken: staffToken,
};
