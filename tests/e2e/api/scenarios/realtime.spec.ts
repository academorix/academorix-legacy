import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { unique } from "../support/create";
import { API_URL } from "../support/env";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import { PERSONAS, signInAs, signInAsTenantB } from "../support/personas";

/*
 * live (/live/changes), presence (/presence) and studio-sync (/studio/sync/:boardId): the three
 * Encore streams. They are WebSockets, so these scenarios use Node's built-in WebSocket with the
 * bearer token in the upgrade request (the mobile path; the console uses its cookie).
 *
 *   live         `hello`, then a `change` per committed write inside the caller's STAFF grants
 *                (ids only, no tenant, no scope path); families never get a feed.
 *   presence     join / leave / state in Rooms; admission is the owner's read check; events are
 *                content-free (identity, state, room, seq, version).
 *   studio-sync  one Live Board: `hello` {canEdit}, sync1 -> sync2, update fan-out to other
 *                editors only, aware relay, read-only users get `read_only`.
 *
 * Not covered: Yjs document convergence (needs the `yjs` library, not a dependency of the e2e
 * package); the updates sent here are the empty Yjs update (two zero bytes), which is valid.
 */
const SERVICE = "realtime";

// --- local helpers (shared helpers are owned by another agent) ----------------------------------
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(asRecord) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const missingId = (prefix: string): string =>
  `${prefix}_0${Array.from({ length: 25 }, () => "0123456789abcdefghjkmnpqrstvwxyz"[Math.floor(Math.random() * 32)]).join("")}`;

function must(
  res: ApiResponse,
  persona: string,
  cond: boolean,
  summary: string,
  severity: Severity = "wrong-status",
  body?: unknown,
): void {
  if (!cond)
    record({
      severity: res.status >= 500 ? "5xx" : severity,
      check: "scenario",
      service: SERVICE,
      endpoint: `${res.method} ${res.path}`,
      method: res.method,
      path: res.path,
      persona,
      summary,
      request: { body },
      res,
    });
  expect(
    cond,
    `${summary} :: ${res.method} ${res.path} -> ${res.status} ${res.code ?? ""} ${res.message ?? ""}`,
  ).toBe(true);
}
const ok = (
  res: ApiResponse,
  persona: string,
  what: string,
  body?: unknown,
): Record<string, unknown> => {
  must(
    res,
    persona,
    res.status >= 200 && res.status < 300,
    `${what} should succeed`,
    "wrong-status",
    body,
  );
  return asRecord(res.json);
};

/** A stream finding has no HTTP response; record it against the upgrade path with a stub. */
function streamFinding(
  path: string,
  persona: string,
  summary: string,
  severity: Severity,
  detail: unknown,
): void {
  const res: ApiResponse = {
    method: "GET",
    path,
    status: 101,
    ok: true,
    headers: {},
    text: JSON.stringify(detail),
    json: detail,
    code: undefined,
    message: undefined,
    traceId: undefined,
    durationMs: 0,
  };
  record({
    severity,
    check: "scenario",
    service: SERVICE,
    endpoint: `WS ${path}`,
    method: "GET",
    path,
    persona,
    summary,
    request: {},
    res,
  });
}
function mustStream(
  path: string,
  persona: string,
  cond: boolean,
  summary: string,
  severity: Severity,
  detail: unknown,
): void {
  if (!cond) streamFinding(path, persona, summary, severity, detail);
  expect(cond, `${summary} :: ${path} ${JSON.stringify(detail).slice(0, 300)}`).toBe(true);
}

// --- a tiny WebSocket client ---------------------------------------------------------------------
type Frame = Record<string, unknown>;
interface WsLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: string, fn: (ev: { data?: unknown; code?: number }) => void): void;
}

class Sock {
  readonly frames: Frame[] = [];
  opened = false;
  closed = false;
  closeCode: number | undefined;
  private readonly ws: WsLike;
  readonly settled: Promise<void>;

  constructor(
    readonly path: string,
    token: string | null,
    query: Record<string, string> = {},
  ) {
    const qs = new URLSearchParams(query).toString();
    const url = `${API_URL.replace(/^http/, "ws")}${path}${qs ? `?${qs}` : ""}`;
    const Ctor = (
      globalThis as unknown as {
        WebSocket: new (u: string, init?: { headers: Record<string, string> }) => WsLike;
      }
    ).WebSocket;
    this.ws = new Ctor(url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
    this.settled = new Promise((resolve) => {
      this.ws.addEventListener("open", () => {
        this.opened = true;
        resolve();
      });
      this.ws.addEventListener("message", (ev) => {
        try {
          this.frames.push(JSON.parse(String(ev.data)) as Frame);
        } catch {
          this.frames.push({ t: "unparseable", raw: String(ev.data).slice(0, 100) });
        }
      });
      this.ws.addEventListener("close", (ev) => {
        this.closed = true;
        this.closeCode = ev.code;
        resolve();
      });
      this.ws.addEventListener("error", () => resolve());
    });
  }

  send(frame: Frame): void {
    this.ws.send(JSON.stringify(frame));
  }
  close(): void {
    try {
      this.ws.close();
    } catch {
      // already closed
    }
  }
  of(t: string): Frame[] {
    return this.frames.filter((f) => f.t === t);
  }
}

/** Wait (polling, no fixed sleep) for a frame matching `pred`; returns it. */
async function waitFor(
  s: Sock,
  pred: (f: Frame) => boolean,
  what: string,
  timeout = 15_000,
): Promise<Frame> {
  let hit: Frame | undefined;
  await expect
    .poll(() => (hit = s.frames.find(pred)) !== undefined, {
      timeout,
      message: `${what} (frames so far: ${JSON.stringify(s.frames).slice(0, 400)})`,
    })
    .toBe(true);
  return hit!;
}

const tokenOf = (c: ApiClient): string => (c as unknown as { bearer: string }).bearer;
async function connectAs(
  email: string,
  path: string,
  query: Record<string, string> = {},
): Promise<Sock> {
  const s = await signInAs(email);
  const token = tokenOf(s.client);
  await s.client.dispose();
  const sock = new Sock(path, token, query);
  await sock.settled;
  return sock;
}

const LAYERS = [
  { id: "equipment", name: "Equipment", visible: true, locked: false },
  { id: "zones", name: "Zones", visible: true, locked: false },
  { id: "drawing", name: "Arrows", visible: true, locked: false },
  { id: "players", name: "Players", visible: true, locked: false },
  { id: "notes", name: "Notes", visible: true, locked: false },
];
const content = () => ({
  schemaVersion: 1,
  mode: "field",
  surfaceId: "generic-field",
  formationId: null,
  layers: LAYERS,
  tokens: [],
  arrows: [],
  zones: [],
  equipment: [],
  notes: [],
  frames: [],
  swim: null,
  sequence: null,
});
const EMPTY_UPDATE = "AAA="; // the empty Yjs update: zero structs, empty delete set

// ------------------------------------------------------------------------------------------------
test.describe("live /live/changes", () => {
  test("hello on connect; no credentials or a bad token are refused", async () => {
    const owner = await connectAs(PERSONAS.owner, "/live/changes");
    try {
      expect(owner.opened, "an authenticated socket opens").toBe(true);
      const hello = await waitFor(owner, (f) => f.t === "hello", "the first frame is hello");
      expect(owner.frames[0], "hello comes first").toBe(hello);
    } finally {
      owner.close();
    }
    for (const [name, token] of [
      ["no credentials", null],
      ["a bad bearer token", "not-a-real-token-0000000000"],
    ] as const) {
      const s = new Sock("/live/changes", token);
      await s.settled;
      mustStream(
        "/live/changes",
        "anonymous",
        !s.opened && s.frames.length === 0,
        `${name}: the upgrade is refused and no frame is sent`,
        "wrong-status",
        { opened: s.opened, frames: s.frames },
      );
      s.close();
    }
  });

  test("a committed write reaches staff of the tenant as an ids-only change; families and tenant B hear nothing", async ({
    as,
  }) => {
    const owner = await as("owner");
    const athlete = arr(asRecord((await owner.get("/people/athletes")).json).items)[0];
    test.skip(!athlete, "no seeded athlete to write to");
    const athleteId = str(asRecord(athlete!.athlete).id);

    // B's token (the same user, other academy): the query string must not move it into A.
    const b = await signInAsTenantB();
    const bSock = new Sock("/live/changes", tokenOf(b.client), {
      tenantId: str(asRecord((await owner.get("/identity/me")).json).activeTenantId),
      scopePath: "root",
    });
    const [ownerSock, adminSock, guardianSock] = await Promise.all([
      connectAs(PERSONAS.owner, "/live/changes"),
      connectAs(PERSONAS.admin, "/live/changes"),
      connectAs(PERSONAS.guardian, "/live/changes"),
    ]);
    await bSock.settled;
    try {
      for (const s of [ownerSock, adminSock, guardianSock, bSock])
        await waitFor(s, (f) => f.t === "hello", "hello");
      // An empty patch is a committed update (and announces it).
      const patch = await owner.patch(`/people/athletes/${athleteId}`, { patch: {} });
      ok(patch, "owner", "update the athlete (empty patch)");
      for (const [name, s] of [
        ["owner", ownerSock],
        ["admin", adminSock],
      ] as const) {
        const f = await waitFor(
          s,
          (x) => x.t === "change" && x.id === athleteId,
          `${name} hears the athlete change`,
        );
        mustStream(
          "/live/changes",
          name,
          f.resource === "athlete" && f.op === "update" && !Number.isNaN(Date.parse(str(f.at))),
          "the frame names resource, id, op and time",
          "schema-gap",
          f,
        );
        mustStream(
          "/live/changes",
          name,
          Object.keys(f).sort().join() === "at,id,op,resource,t",
          "a change frame carries ids only: no tenant, scope path or record fields",
          "isolation",
          f,
        );
      }
      // Everyone else had their chance to get it (the staff frames arrived through the same relay).
      mustStream(
        "/live/changes",
        "guardian",
        !guardianSock.frames.some((f) => f.t === "change"),
        "a family grant never turns into a feed of record ids",
        "isolation",
        guardianSock.frames,
      );
      mustStream(
        "/live/changes",
        "tenantB",
        !bSock.frames.some((f) => f.t === "change"),
        "another academy hears nothing, even with a client-sent tenant in the query",
        "isolation",
        bSock.frames,
      );
    } finally {
      for (const s of [ownerSock, adminSock, guardianSock, bSock]) s.close();
      await b.client.dispose();
    }
  });

  test("a write that does not commit announces nothing", async ({ as }) => {
    const owner = await as("owner");
    // A fresh athlete of its own: seeded athletes are written by tests running alongside.
    const tag = Array.from({ length: 6 }, () => "abcdefghij"[Math.floor(Math.random() * 10)]).join(
      "",
    );
    const made = await owner.post("/people/athletes", {
      athlete: {
        firstName: `Rt${tag}`,
        lastName: `Live${tag}`,
        dateOfBirth: `${new Date().getUTCFullYear() - 10}-06-15`,
        gender: "male",
      },
      guardians: [
        {
          firstName: `Gia${tag}`,
          lastName: `Live${tag}`,
          email: `e2e-rt-${tag}-${Date.now()}@e2e.invalid`,
          relationship: "mother",
          isPrimary: true,
        },
      ],
      documents: [],
      enrollment: null,
      membership: null,
    });
    const athleteId = str(asRecord(asRecord(made.json).athlete).id);
    test.skip(!athleteId, "could not create an athlete");
    const mine = (f: Frame) => f.t === "change" && f.id === athleteId;
    const sock = await connectAs(PERSONAS.owner, "/live/changes");
    try {
      await waitFor(sock, (f) => f.t === "hello", "hello");
      const bad = await owner.patch(`/people/athletes/${athleteId}`, {
        patch: { firstName: "" },
      });
      must(bad, "owner", bad.status >= 400 && bad.status < 500, "an invalid patch is a 4xx");
      // A good write is the barrier: once its notice arrives, an earlier refused write would have too.
      ok(
        await owner.patch(`/people/athletes/${athleteId}`, { patch: {} }),
        "owner",
        "a valid patch",
      );
      await waitFor(sock, mine, "the valid write is announced");
      mustStream(
        "/live/changes",
        "owner",
        sock.frames.filter(mine).length === 1,
        "only the committed write produced a notice",
        "wrong-status",
        sock.frames,
      );
    } finally {
      sock.close();
      await owner.post("/people/archive/athletes", { ids: [athleteId], reason: "e2e cleanup" });
    }
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("presence /presence", () => {
  test("rooms: join, snapshot, state, record_changed, leave; events are content-free", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const board = ok(
      await owner.post("/studio/boards", {
        title: unique("presence"),
        sportKey: "football",
        teamId: null,
        content: content(),
        sharedWithAthletes: false,
      }),
      "owner",
      "a personal board",
    );
    const boardId = str(board.id);
    cleanup.add("archive board", () => owner.put(`/studio/items/board/${boardId}/archive`));
    const room = `board:${boardId}`;
    const [o, a] = await Promise.all([
      connectAs(PERSONAS.owner, "/presence"),
      connectAs(PERSONAS.admin, "/presence"),
    ]);
    try {
      const hello = await waitFor(o, (f) => f.t === "hello", "owner hello");
      await waitFor(a, (f) => f.t === "hello", "admin hello");
      mustStream(
        "/presence",
        "owner",
        typeof hello.userId === "string" && hello.userId !== "",
        "hello names who the server took the socket to be",
        "schema-gap",
        hello,
      );

      o.send({ t: "join", room });
      const snap = await waitFor(
        o,
        (f) => f.t === "snapshot" && f.room === room,
        "owner gets a snapshot",
      );
      mustStream(
        "/presence",
        "owner",
        Array.isArray(snap.participants) &&
          typeof snap.seq === "number" &&
          typeof snap.total === "number",
        "snapshot has participants, seq and total",
        "schema-gap",
        snap,
      );

      a.send({ t: "join", room });
      await waitFor(a, (f) => f.t === "snapshot" && f.room === room, "admin gets a snapshot");
      const joined = await waitFor(
        o,
        (f) => f.t === "joined" && asRecord(f.participant).userId !== hello.userId,
        "owner is told the admin joined",
      );
      mustStream(
        "/presence",
        "owner",
        asRecord(joined.participant).state === "viewing" &&
          typeof asRecord(joined.participant).colour === "number",
        "a joiner starts as viewing with a colour",
        "schema-gap",
        joined,
      );

      a.send({ t: "state", room, state: "editing" });
      const st = await waitFor(
        o,
        (f) => f.t === "state" && f.room === room,
        "owner sees the admin's state change",
      );
      mustStream(
        "/presence",
        "owner",
        asRecord(st.participant).state === "editing",
        "the state change carries the new state",
        "wrong-status",
        st,
      );

      // An owner's save is forwarded into the Room as record_changed with the new version.
      ok(
        await owner.post("/studio/boards", {
          title: str(board.title),
          sportKey: "football",
          teamId: null,
          content: content(),
          sharedWithAthletes: false,
          id: boardId,
          version: 1,
        }),
        "owner",
        "save the board again",
      );
      const rc = await waitFor(
        a,
        (f) => f.t === "record_changed" && f.room === room,
        "the admin hears the board was saved",
      );
      mustStream(
        "/presence",
        "admin",
        rc.version === 2,
        "record_changed carries the new version",
        "wrong-status",
        rc,
      );

      a.send({ t: "heartbeat" });
      a.send({ t: "leave", room });
      const left = await waitFor(
        o,
        (f) => f.t === "left" && f.room === room,
        "the owner is told the admin left",
      );
      mustStream(
        "/presence",
        "owner",
        typeof asRecord(left.participant).userId === "string",
        "left names the participant",
        "schema-gap",
        left,
      );

      // Content-free: only the allowed top-level and participant keys ever appear.
      const TOP = new Set([
        "t",
        "room",
        "seq",
        "participant",
        "participants",
        "truncated",
        "total",
        "version",
        "by",
        "mode",
        "code",
        "userId",
      ]);
      const PART = new Set(["userId", "name", "avatarRef", "colour", "state"]);
      for (const f of [...o.frames, ...a.frames]) {
        mustStream(
          "/presence",
          "owner",
          Object.keys(f).every((k) => TOP.has(k)),
          `frame ${str(f.t)} has only presence keys`,
          "isolation",
          f,
        );
        for (const p of [
          f.participant,
          ...(Array.isArray(f.participants) ? f.participants : []),
        ].filter(Boolean))
          mustStream(
            "/presence",
            "owner",
            Object.keys(asRecord(p)).every((k) => PART.has(k)),
            "participants carry identity and state only",
            "isolation",
            p,
          );
      }
    } finally {
      o.close();
      a.close();
    }
  });

  test("admission is the owner's read check: families, other academies and unknown records get not_found", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const board = ok(
      await owner.post("/studio/boards", {
        title: unique("presence-acl"),
        sportKey: "football",
        teamId: null,
        content: content(),
        sharedWithAthletes: false,
      }),
      "owner",
      "a personal board",
    );
    const boardId = str(board.id);
    cleanup.add("archive board", () => owner.put(`/studio/items/board/${boardId}/archive`));
    const b = await signInAsTenantB();
    const sockets: Record<string, Sock> = {
      guardian: await connectAs(PERSONAS.guardian, "/presence"),
      athlete: await connectAs(PERSONAS.athlete, "/presence"),
      frontDesk: await connectAs(PERSONAS.frontDesk, "/presence"),
      tenantB: new Sock("/presence", tokenOf(b.client)),
      owner: await connectAs(PERSONAS.owner, "/presence"),
    };
    await sockets.tenantB!.settled;
    try {
      for (const s of Object.values(sockets)) await waitFor(s, (f) => f.t === "hello", "hello");
      for (const [name, s] of Object.entries(sockets)) {
        if (name === "owner") continue;
        s.send({ t: "join", room: `board:${boardId}` });
      }
      for (const name of ["guardian", "athlete", "frontDesk", "tenantB"]) {
        const e = await waitFor(sockets[name]!, (f) => f.t === "error", `${name} is refused`);
        mustStream(
          "/presence",
          name,
          e.code === "not_found" && !sockets[name]!.frames.some((f) => f.t === "snapshot"),
          `${name} cannot join someone else's personal board room`,
          "isolation",
          sockets[name]!.frames,
        );
      }
      sockets.owner!.send({ t: "join", room: `board:${missingId("brd")}` });
      const unknown = await waitFor(
        sockets.owner!,
        (f) => f.t === "error",
        "an unknown record is refused",
      );
      mustStream(
        "/presence",
        "owner",
        unknown.code === "not_found",
        "a room for a record that does not exist is not_found",
        "wrong-status",
        unknown,
      );
      sockets.owner!.send({ t: "join", room: `invoice:${missingId("inv")}` });
      await waitFor(
        sockets.owner!,
        (f) => f.t === "error" && f.room !== `board:${boardId}` && f.code === "not_found",
        "a type without an access check is not_found",
      );
      // Malformed frames are dropped without killing the connection.
      sockets.owner!.send({ t: "join", room: "not a room" });
      sockets.owner!.send({ t: "state", room: `board:${boardId}`, state: "dancing" });
      sockets.owner!.send({ t: "shout" });
      sockets.owner!.send({ t: "heartbeat" });
      sockets.owner!.send({ t: "join", room: `board:${boardId}` });
      await waitFor(
        sockets.owner!,
        (f) => f.t === "snapshot" && f.room === `board:${boardId}`,
        "the connection survives malformed frames and still joins",
      );
      mustStream(
        "/presence",
        "owner",
        !sockets.owner!.closed,
        "malformed frames do not close the socket",
        "wrong-status",
        sockets.owner!.frames,
      );
    } finally {
      for (const s of Object.values(sockets)) s.close();
      await b.client.dispose();
    }
  });

  test("no credentials: the upgrade is refused", async () => {
    const s = new Sock("/presence", null);
    await s.settled;
    mustStream(
      "/presence",
      "anonymous",
      !s.opened && s.frames.length === 0,
      "an anonymous presence socket is refused",
      "wrong-status",
      { opened: s.opened },
    );
    const bad = new Sock("/presence", "garbage-garbage-garbage");
    await bad.settled;
    mustStream("/presence", "anonymous", !bad.opened, "a bad token is refused", "wrong-status", {
      opened: bad.opened,
    });
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("studio-sync /studio/sync/:boardId", () => {
  test("hello, sync, update fan-out to the other editor only, awareness, read-only refusal", async ({
    as,
    cleanup,
  }) => {
    const owner = await as("owner");
    const team = arr(asRecord((await owner.get("/studio/teams")).json).teams).find(
      (t) => t.canEdit === true,
    );
    test.skip(!team, "no team the owner may edit");
    const board = ok(
      await owner.post("/studio/boards", {
        title: unique("sync"),
        sportKey: str(team!.sportKey),
        teamId: str(team!.id),
        content: content(),
        sharedWithAthletes: false,
      }),
      "owner",
      "a team board",
    );
    const boardId = str(board.id);
    cleanup.add("archive board", () => owner.put(`/studio/items/board/${boardId}/archive`));
    const path = `/studio/sync/${boardId}`;
    const [o, a, fd] = await Promise.all([
      connectAs(PERSONAS.owner, path),
      connectAs(PERSONAS.admin, path),
      connectAs(PERSONAS.frontDesk, path),
    ]);
    try {
      const ho = await waitFor(o, (f) => f.t === "hello", "owner hello");
      const ha = await waitFor(a, (f) => f.t === "hello", "admin hello");
      const hf = await waitFor(fd, (f) => f.t === "hello", "front desk hello");
      mustStream(
        path,
        "owner",
        ho.canEdit === true && ha.canEdit === true,
        "owner and admin may edit a team board",
        "wrong-status",
        [ho, ha],
      );
      mustStream(
        path,
        "frontDesk",
        hf.canEdit === false,
        "front desk can read the board but not edit it",
        "wrong-status",
        hf,
      );
      mustStream(
        path,
        "owner",
        typeof ho.self === "string" && ho.self !== ha.self && typeof ho.colour === "number",
        "each connection has its own key and a colour",
        "schema-gap",
        [ho, ha],
      );

      // sync1 with the empty state vector gets the full document back.
      o.send({ t: "sync1", sv: "AA==" });
      const sync = await waitFor(o, (f) => f.t === "sync2", "sync2 comes back");
      mustStream(
        path,
        "owner",
        typeof sync.update === "string" && typeof sync.sv === "string",
        "sync2 carries an update and the server's state vector",
        "schema-gap",
        sync,
      );

      // An editor's update reaches the other editor and the reader, never the sender.
      o.send({ t: "update", update: EMPTY_UPDATE });
      await waitFor(
        a,
        (f) => f.t === "update" && f.update === EMPTY_UPDATE,
        "the admin receives the update",
      );
      await waitFor(
        fd,
        (f) => f.t === "update" && f.update === EMPTY_UPDATE,
        "a reader receives updates too",
      );
      mustStream(
        path,
        "owner",
        !o.frames.some((f) => f.t === "update"),
        "the sender is not sent its own update back",
        "wrong-status",
        o.frames,
      );

      // Awareness is relayed with the peer's identity.
      o.send({ t: "aware", cursor: { x: 1, y: 2 }, selection: ["t1"] });
      const aw = await waitFor(a, (f) => f.t === "aware", "the admin sees the owner's cursor");
      mustStream(
        path,
        "admin",
        asRecord(aw.cursor).x === 1 &&
          asRecord(aw.peer).key === ho.self &&
          Array.isArray(aw.selection),
        "awareness carries cursor, selection and the peer key",
        "wrong-status",
        aw,
      );

      // Limits and read-only.
      fd.send({ t: "update", update: EMPTY_UPDATE });
      const ro = await waitFor(fd, (f) => f.t === "error", "a reader writing is refused");
      mustStream(
        path,
        "frontDesk",
        ro.code === "read_only",
        "a read-only user's update is `read_only`",
        "wrong-status",
        ro,
      );
      o.send({ t: "update", update: "A".repeat(90_000) });
      const big = await waitFor(o, (f) => f.t === "error", "an oversized update is refused");
      mustStream(
        path,
        "owner",
        big.code === "too_large",
        "an update over 64 KiB is `too_large`",
        "wrong-status",
        big,
      );
      mustStream(
        path,
        "owner",
        !a.frames.some((f) => f.t === "update" && f.update === "A".repeat(90_000)),
        "the refused update was not relayed",
        "isolation",
        a.frames.length,
      );
      // Garbage frames are dropped, not fatal.
      o.send({ t: "update", update: "***not base64***" });
      o.send({ t: "mystery" });
      o.send({ t: "heartbeat" });
      mustStream(
        path,
        "owner",
        !o.closed,
        "malformed frames do not close the socket",
        "wrong-status",
        o.frames,
      );

      // Leaving is announced.
      a.close();
      const pl = await waitFor(o, (f) => f.t === "peer_left", "the owner is told the admin left");
      mustStream(
        path,
        "owner",
        pl.key === ha.self,
        "peer_left names the connection that left",
        "wrong-status",
        pl,
      );
    } finally {
      o.close();
      a.close();
      fd.close();
    }
  });

  test("refused: unknown boards, other academies, families, anonymous", async ({ as, cleanup }) => {
    const owner = await as("owner");
    const board = ok(
      await owner.post("/studio/boards", {
        title: unique("sync-acl"),
        sportKey: "football",
        teamId: null,
        content: content(),
        sharedWithAthletes: false,
      }),
      "owner",
      "a personal board",
    );
    const boardId = str(board.id);
    cleanup.add("archive board", () => owner.put(`/studio/items/board/${boardId}/archive`));
    const b = await signInAsTenantB();
    try {
      const cases: [string, Sock][] = [
        ["tenant B", new Sock(`/studio/sync/${boardId}`, tokenOf(b.client))],
        ["a guardian", await connectAs(PERSONAS.guardian, `/studio/sync/${boardId}`)],
        ["an athlete", await connectAs(PERSONAS.athlete, `/studio/sync/${boardId}`)],
        [
          "front desk on a personal board",
          await connectAs(PERSONAS.frontDesk, `/studio/sync/${boardId}`),
        ],
        [
          "the owner on an unknown board",
          await connectAs(PERSONAS.owner, `/studio/sync/${missingId("brd")}`),
        ],
        ["the owner on a malformed id", await connectAs(PERSONAS.owner, "/studio/sync/not-an-id")],
      ];
      for (const [name, s] of cases) {
        await s.settled;
        await expect
          .poll(() => s.frames.some((f) => f.t === "error") || s.closed, {
            timeout: 10_000,
            message: `${name}: refused`,
          })
          .toBe(true);
        const e = s.frames.find((f) => f.t === "error");
        mustStream(
          s.path,
          name,
          (!s.opened || e?.code === "not_found" || e?.code === "unavailable") &&
            !s.frames.some((f) => f.t === "hello"),
          `${name}: no hello, a not_found error or a refused upgrade`,
          "isolation",
          s.frames,
        );
        s.close();
      }
      const anon = new Sock(`/studio/sync/${boardId}`, null);
      await anon.settled;
      mustStream(
        `/studio/sync/${boardId}`,
        "anonymous",
        !anon.opened,
        "anonymous is refused at the upgrade",
        "wrong-status",
        { opened: anon.opened },
      );
    } finally {
      await b.client.dispose();
    }
  });
});
