// The endpoint registry rows of a declaration (row 14.22 / FS-Q, lead's YES 19 Nov: services/endpoints.json is
// emitted from the declarations instead of hand-edited). A row is the metadata Encore does not carry:
// `resource` and `invalidates` (hooks, Refine), `permission`, `audit`, `specialCategory`, `idempotent`, plus the
// wire facts (`expose`, `auth`, `method`, `path`) the hooks generator reads. The field order is the order the
// committed file already has, so a declared service's rows stay where they were.
//
// Only an endpoint that names its `meta.resource` is registered: that is what the registry is (a registered
// endpoint has a resource its hooks refresh), and it is how the 244 hand-written rows read today. An endpoint
// with no `meta.resource` writes no row and is left out (as the ~1,100 unregistered endpoints are today).
//
// Pure: no file is read here.

/** The service-qualified name the registry uses: `<service>.<endpoint export name>`. */
export const registryKey = (service, endpoint) => `${service}.${endpoint}`;

/**
 * The rows of one declared service, in the declaration's order: `[[key, row], ...]`.
 * @param {{ name: string, endpoints: object[] }} model the declaration as `readServiceFrom` returns it
 */
export function registryRows(model) {
  const rows = [];
  for (const e of model.endpoints) {
    const meta = e.meta ?? null;
    if (!meta || typeof meta.resource !== "string" || meta.resource === "") continue;
    const exposed = e.http.expose !== false;
    const row = {
      expose: exposed,
      auth: e.http.auth === undefined ? exposed : e.http.auth === true,
      method: e.http.method,
      path: e.http.path,
      resource: meta.resource,
    };
    if (Array.isArray(meta.invalidates) && meta.invalidates.length)
      row.invalidates = [...meta.invalidates];
    if (e.kind === "action" && e.idempotency !== null && e.idempotency !== undefined)
      row.idempotent = true;
    if (e.permission && typeof e.permission === "object" && typeof e.permission.key === "string")
      row.permission = e.permission.key;
    if (e.audit && typeof e.audit.action === "string") row.audit = e.audit.action;
    // `specialCategory` (ACA-3002 item 3; the key was `sensitive`): the client keeps no read of this
    // endpoint (gcTime 0, never persisted). Encore's own `http.sensitive` (traces) keeps its name in `api()`.
    if (e.http.sensitive === true || meta.sensitive === true) row.specialCategory = true;
    rows.push([registryKey(model.name, e.name), row]);
  }
  return rows;
}

/**
 * The registry after the declared services own their rows. `existing` is the parsed committed file;
 * `declared` maps each declared service name to `{ rows, endpoints }`: its emitted rows and the names of
 * every endpoint the declaration DECLARES (a hand-written endpoint, listed under `handWritten`, is not
 * declared: its old row is not the generator's and stays where it is). Rows of every other service are
 * kept, in their order. A declared service's emitted rows are written where its first old row of a declared
 * endpoint was (or at the end when it had none). An old row of a DECLARED endpoint that is not emitted again
 * (it names no `meta.resource`) is DROPPED from the result and reported in `dropped`: the caller refuses to
 * write while anything would be dropped, because the hooks generator reads those rows (reviewer finding,
 * 19 Nov: the first run after a conversion silently removed 50 committed rows).
 * @param {Record<string, object>} existing
 * @param {Map<string, { rows: [string, object][], endpoints: string[] }>} declared
 * @returns {{ rows: Record<string, object>, dropped: string[] }}
 */
export function mergeRegistry(existing, declared) {
  const split = (key) => {
    const dot = key.indexOf(".");
    return dot < 0 ? [null, key] : [key.slice(0, dot), key.slice(dot + 1)];
  };
  const out = {};
  const dropped = [];
  const placed = new Set();
  const emitted = new Set([...declared.values()].flatMap((d) => d.rows.map(([k]) => k)));
  const place = (service) => {
    if (placed.has(service)) return;
    placed.add(service);
    for (const [k, v] of declared.get(service)?.rows ?? []) out[k] = v;
  };
  for (const [key, row] of Object.entries(existing)) {
    const [service, endpoint] = split(key);
    const d = service === null ? undefined : declared.get(service);
    if (d && d.endpoints.includes(endpoint)) {
      if (!emitted.has(key)) dropped.push(key);
      place(service);
    } else out[key] = row;
  }
  for (const service of declared.keys()) place(service);
  return { rows: out, dropped };
}
