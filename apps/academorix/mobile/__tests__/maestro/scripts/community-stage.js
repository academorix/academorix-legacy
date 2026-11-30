// Stages the academy community for the community journeys, through the community HTTP endpoints of
// the LOCAL backend (`encore run`, seeded; the local-only POST /dev/sign-in mints the sessions).
// Release gate: a moderation contact (a setting) and someone on the safeguarding lead rota (the
// seed's owner holds it). Tenant and scope are never request parameters beyond the audience a post
// is addressed to; the server checks it against the caller's reach.
//
// env:    API_URL (default http://localhost:4000)
// output: bodyTagged / postTagged (a post that tags Adam, who has photo consent, by his coach),
//         bodyReport / postReport (a plain post to report), liveId / liveTitle (a live stream),
//         taggedName (shown on the card to Adam's family).
// Bodies are `sentinel-community-<hex>-never-printed`, so a flow finds exactly its own rows.
// POST /community/live carries a stream key that is never stored here: it is not read.
const API = typeof API_URL !== "undefined" && API_URL ? API_URL : "http://localhost:4000";
const TEAM = "elite.sport.downtown.tea_u10";
const ELITE = "Elite Sports Academy";
// Adam Al Mansoori (Sara's son, U10 Boys, photo consent yes) and Ibrahim Youssef (consent no).
const ADAM = "Adam Al Mansoori";

function id() {
  return String(Date.now()) + "-" + String(Math.floor(Math.random() * 1e9));
}
function call(method, path, token, body) {
  const opts = { headers: { "Content-Type": "application/json", "Idempotency-Key": id() } };
  if (token) opts.headers.Authorization = "Bearer " + token;
  if (body) opts.body = JSON.stringify(body);
  const url = API + path;
  const res =
    method === "GET"
      ? http.get(url, opts)
      : method === "PUT"
        ? http.put(url, opts)
        : http.post(url, opts);
  return { status: res.status, json: res.body ? json(res.body) : null };
}
function session(email) {
  const s = call("POST", "/dev/sign-in", null, { email: email });
  if (s.status !== 200)
    throw new Error("dev sign-in failed (" + s.status + "): is the backend local and seeded?");
  const token = s.json.token;
  const me = call("GET", "/identity/me", token);
  const m = (me.json.memberships || []).filter(function (x) {
    return x.tenant.name === ELITE;
  })[0];
  if (!m) throw new Error(email + " is not a member of " + ELITE);
  if (me.json.activeTenantId !== m.tenant.id)
    call("POST", "/identity/switch-tenant", token, { tenantId: m.tenant.id });
  return token;
}
function sentinel(topic) {
  return (
    "sentinel-" +
    topic +
    "-" +
    Math.floor(Math.random() * 0xffffffff).toString(16) +
    "-never-printed"
  );
}

const owner = session("reem@elite.academy");
const sara = session("sara@elite.academy");
const coaches = [session("omar@elite.academy"), session("daniel@elite.academy")];

const gate = call("PUT", "/settings/values", owner, {
  scope: "tenant",
  key: "community.moderationContact",
  value: "safeguarding@e2e-academy.example",
});
if (gate.status !== 200) throw new Error("could not set the moderation contact: " + gate.status);
[sara].concat(coaches).forEach(function (t) {
  const r = call("POST", "/community/rules/accept", t, { version: 1 });
  if (r.status !== 200) throw new Error("rules accept failed: " + r.status);
});

// Posting is rate limited per member (10 an hour): a second coach takes over on a 429.
function post(extra) {
  for (let i = 0; i < coaches.length; i++) {
    const r = call(
      "POST",
      "/community/posts",
      coaches[i],
      Object.assign({ scopePath: TEAM }, extra),
    );
    if (r.status === 429) continue;
    if (r.status !== 200) throw new Error("createPost failed: " + r.status);
    return r.json.id;
  }
  throw new Error("both coaches are rate limited: restart the local backend");
}
function taggable() {
  const r = call("GET", "/community/taggable?scopePath=" + TEAM, coaches[0]);
  return (r.json.athletes || []).filter(function (a) {
    return a.name === ADAM;
  })[0];
}

const adam = taggable();
if (!adam || !adam.photoConsent)
  throw new Error("the seed's " + ADAM + " should have photo consent");
output.taggedName = ADAM;
output.bodyTagged = sentinel("community-tagged");
output.postTagged = post({
  body: output.bodyTagged,
  taggedAthleteIds: [adam.athleteId],
  photos: [{ name: "team.jpg", mime: "image/jpeg", sizeBytes: 1000, url: "file:///e2e-team.jpg" }],
});
output.bodyReport = sentinel("community-report");
output.postReport = post({ body: output.bodyReport, noAthletesConfirmed: true });

// A live stream (the fake video provider locally); a team with children who have no video consent
// needs the camera confirmation.
let live = null;
for (let i = 0; i < coaches.length && !live; i++) {
  const title = sentinel("community-live");
  const r = call("POST", "/community/live", coaches[i], {
    scopePath: TEAM,
    title: title,
    cameraExcludesConfirmed: true,
  });
  if (r.status === 200) live = { id: r.json.id, title: title };
  else if (r.status !== 429) throw new Error("startLiveSession failed: " + r.status);
}
if (!live) throw new Error("could not start a live stream");
output.liveId = live.id;
output.liveTitle = live.title;
