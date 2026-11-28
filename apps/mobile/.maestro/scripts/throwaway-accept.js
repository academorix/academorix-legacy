// ACA-278. The throwaway family finishes signing up: it opens its first sign-in link (which also
// verifies the address) and accepts the academy's family invite, so the account has the family
// persona the app needs. Through the API, as the app's join screen would; the app part of the
// journey (sign in, delete, refused) runs on the simulator afterwards.
// Reads output.inboxToken (staging-inbox-wait.yaml) and output.throwaway (throwaway-provision.js);
// adds output.throwaway.guardianToken, checked after the deletion by throwaway-sessions-ended.js.
// env: API_URL.
function key() {
  return "e2e-aca278-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}
if (!output.inboxToken) throw new Error("no sign-in link to open");

// 1. The link signs the account in (no callback: the session comes back as JSON / set-auth-token).
const verify = http.get(
  API_URL + "/auth/magic-link/verify?token=" + encodeURIComponent(output.inboxToken),
);
output.inboxToken = null; // spent
if (verify.status !== 200)
  throw new Error("the first sign-in link failed (HTTP " + verify.status + ")");
const body = json(verify.body);
const token = body.token || (verify.headers && verify.headers["set-auth-token"]);
if (!token) throw new Error("the first sign-in link returned no session token");
const auth = { Authorization: "Bearer " + token };

// 2. Accept every open invite (one: the athlete the front desk linked).
const mine = http.get(API_URL + "/people/invites/mine", { headers: auth });
if (mine.status !== 200) throw new Error("reading the invites failed (HTTP " + mine.status + ")");
const invites = json(mine.body).invites || [];
if (invites.length === 0)
  throw new Error(
    "no open family invite for the throwaway account (held while the academy is not live?)",
  );
for (let i = 0; i < invites.length; i++) {
  const accepted = http.request(API_URL + "/people/invites/" + invites[i].inviteId + "/accept", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: auth.Authorization,
      "Idempotency-Key": key(),
    },
    body: "{}",
  });
  if (accepted.status !== 200)
    throw new Error("accepting the family invite failed (HTTP " + accepted.status + ")");
}

output.throwaway.guardianToken = token;
