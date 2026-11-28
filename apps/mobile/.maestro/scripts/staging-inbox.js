// ACA-278. Reads the newest sign-in link mailed to INBOX_EMAIL that this run has not used yet, from
// the e2e inbox: the Resend Receiving API on the catch-all domain E2E_INBOX_DOMAIN (a human sets up
// the domain and the read-only key). It leaves the link's token in output.inboxToken, or null while
// nothing new has arrived (../subflows/staging-inbox-wait.yaml polls). The token is a credential: it
// goes to output only, never to a log line. A message without a sign-in link (the family invite) is
// marked seen and skipped.
// env: INBOX_EMAIL, E2E_INBOX_API_KEY (secret, from Infisical /ci; never written in a file).
const MAX_TRIES = 36; // 36 checks about 5 s apart: three minutes for the mail to arrive
const RESEND = "https://api.resend.com";
// The sign-in link (https://<site>/auth/magic?token=…, or Better Auth's /magic-link/verify?token=…);
// `;` also matches the HTML part's `&amp;token=`.
const LINK = /(?:auth\/magic|magic-link(?:\/verify)?)[^"'\s<>]*[?&;]token=([A-Za-z0-9._~-]+)/;

output.inboxTries = (output.inboxTries || 0) + 1;
if (output.inboxTries > MAX_TRIES)
  throw new Error("no new sign-in link for the throwaway address after " + MAX_TRIES + " checks");

const seen = output.inboxSeen ? String(output.inboxSeen).split(",") : [];
const auth = { headers: { Authorization: "Bearer " + E2E_INBOX_API_KEY } };
output.inboxToken = null;

const list = http.get(
  RESEND + "/emails/receiving?limit=20&to=" + encodeURIComponent(String(INBOX_EMAIL).toLowerCase()),
  auth,
);
if (list.status === 401 || list.status === 403)
  throw new Error("the e2e inbox key was refused (" + list.status + ")");
if (list.status === 200) {
  const items = (json(list.body).data || []).filter(function (m) {
    return seen.indexOf(m.id) < 0;
  });
  // Oldest first: a link that arrived earlier is used before a later one.
  items.sort(function (a, b) {
    return a.created_at < b.created_at ? -1 : 1;
  });
  for (let i = 0; i < items.length && !output.inboxToken; i++) {
    const one = http.get(RESEND + "/emails/receiving/" + items[i].id, auth);
    if (one.status !== 200) break; // not readable yet: the next check tries again
    seen.push(items[i].id);
    const mail = json(one.body);
    const match = LINK.exec(String(mail.text || "") + " " + String(mail.html || ""));
    if (match) output.inboxToken = match[1];
  }
  output.inboxSeen = seen.join(",");
}
// Any other status (rate limit, a provider hiccup) leaves the token null: the next check tries again.
