// Reads the last magic link identity emailed to EMAIL from the LOCAL-ONLY dev outbox
// (GET /dev/signup-outbox — not_found outside local / test) and turns the app link
// (https://<site>/auth/magic?token=…) into the app's own scheme, which a simulator opens without
// associated-domain verification. The token is a credential: it goes to output only, never a log.
// env: API_URL (e.g. http://localhost:4000), EMAIL.
const res = http.get(API_URL + "/dev/signup-outbox?email=" + encodeURIComponent(EMAIL));
if (res.status !== 200) throw new Error("dev outbox unavailable: " + res.status);
const entry = json(res.body).entry;
if (!entry || entry.kind !== "magic_link") throw new Error("no magic link in the dev outbox");
const match = /[?&]token=([^&#]+)/.exec(entry.url);
if (!match) throw new Error("the magic link carries no token");
output.magicLink = "academorix://magic-link?token=" + match[1];
