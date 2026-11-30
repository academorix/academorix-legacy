import type {
  BoundaryFinding,
  BoundaryImportApi,
  BoundaryImportJob,
} from "../../contracts/boundary-import";
import type { BoundarySet } from "../../contracts/settings";
import { ApiError } from "../errors";
import { adminOf, recordAudit, type StoredBoundarySet } from "./admin-state";
import { LEAVES, LOCAL_NOW } from "./base";
import { attachFiles, claimFile, officialUploader } from "./files";
import { objectStoreOf } from "./files-data";
import { opsOf, type StoredBoundaryImport } from "./ops-state";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";
import type { World } from "./world";

/*
 * BOUNDARY IMPORT on sample data. A GeoJSON file the demo holds is read for real: its polygons are
 * checked for a ring that is not closed or crosses itself, for shapes that cover the same ground,
 * for shapes outside the authority's area (the area's own box, widened) and for shared names. A
 * zipped shapefile gets the board's sample findings (no projection file, three shapes outside,
 * two that cross, one shared name). The job "reads" for three seconds of the fixture's clock.
 */

const READ_MS = 3000;
const MAX_PAIR_CHECK = 200;
type Pt = readonly [number, number];

const manager = (rt: FixtureRuntime): Caller => {
  const caller = rt.caller("settings");
  if (!caller.official.can.manageSettings)
    throw new ApiError("permission_denied", "Your role cannot import boundaries.");
  return caller;
};
const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);
const iso = (ms: number) => new Date(ms).toISOString();

/* ───────────────────────────────── geometry ───────────────────────────────── */

const cross = (a: Pt, b: Pt, c: Pt) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function segmentsCross(p1: Pt, p2: Pt, p3: Pt, p4: Pt): boolean {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function ringOf(geometry: unknown): Pt[] | null {
  const g = geometry as { type?: string; coordinates?: unknown } | null;
  const first =
    g?.type === "Polygon"
      ? (g.coordinates as unknown[])?.[0]
      : g?.type === "MultiPolygon"
        ? ((g.coordinates as unknown[][])?.[0] as unknown[] | undefined)?.[0]
        : null;
  if (!Array.isArray(first)) return null;
  const ring = first.filter(
    (p): p is Pt => Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number",
  );
  return ring.length === first.length ? ring : null;
}

function validRing(ring: Pt[] | null): boolean {
  if (!ring || ring.length < 4) return false;
  const a = ring[0]!;
  const z = ring[ring.length - 1]!;
  if (a[0] !== z[0] || a[1] !== z[1]) return false;
  if (ring.length > 500) return true;
  for (let i = 0; i < ring.length - 1; i += 1)
    for (let j = i + 2; j < ring.length - 1; j += 1) {
      if (i === 0 && j === ring.length - 2) continue;
      if (segmentsCross(ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!)) return false;
    }
  return true;
}

function inside(p: Pt, ring: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      hit = !hit;
  }
  return hit;
}

const bbox = (ring: Pt[]) => ({
  x0: Math.min(...ring.map((p) => p[0])),
  x1: Math.max(...ring.map((p) => p[0])),
  y0: Math.min(...ring.map((p) => p[1])),
  y1: Math.max(...ring.map((p) => p[1])),
});

/** The authority's area: the box of its smallest areas' centres, widened by about 90 km. */
function jurisdiction(world: World) {
  const centres = LEAVES.map((l) => world.areaOf[l].centre);
  const pad = 0.8;
  return {
    x0: Math.min(...centres.map((c) => c[0])) - pad,
    x1: Math.max(...centres.map((c) => c[0])) + pad,
    y0: Math.min(...centres.map((c) => c[1])) - pad,
    y1: Math.max(...centres.map((c) => c[1])) + pad,
  };
}

interface Read {
  shapes: number;
  findings: BoundaryFinding[];
  projectionNeeded: boolean;
  failed?: "unsupported_format" | "file_unreadable";
}

function readGeojson(world: World, bytes: Uint8Array, nameColumns: readonly string[]): Read {
  let doc: {
    type?: string;
    features?: { geometry?: unknown; properties?: Record<string, unknown> }[];
  };
  try {
    doc = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { shapes: 0, findings: [], projectionNeeded: false, failed: "unsupported_format" };
  }
  const features =
    doc.type === "FeatureCollection" && Array.isArray(doc.features)
      ? doc.features
      : doc.type === "Feature"
        ? [doc as { geometry?: unknown; properties?: Record<string, unknown> }]
        : null;
  if (!features)
    return { shapes: 0, findings: [], projectionNeeded: false, failed: "unsupported_format" };
  const box = jurisdiction(world);
  const rings = features.map((f) => ringOf(f.geometry));
  const findings: BoundaryFinding[] = [];
  const bad: number[] = [];
  const outside: number[] = [];
  rings.forEach((r, i) => {
    // A feature with no outline at all counts as an invalid one.
    if (!validRing(r)) bad.push(i + 1);
    else if (r!.some((p) => p[0] < box.x0 || p[0] > box.x1 || p[1] < box.y0 || p[1] > box.y1))
      outside.push(i + 1);
  });
  if (bad.length)
    findings.push({ kind: "invalid_geometry", shapes: bad, effect: "blocks", fixable: "repair" });
  if (outside.length)
    findings.push({ kind: "outside_jurisdiction", shapes: outside, effect: "blocks" });
  const overlapping = new Set<number>();
  if (features.length <= MAX_PAIR_CHECK)
    for (let i = 0; i < rings.length; i += 1)
      for (let j = i + 1; j < rings.length; j += 1) {
        const a = rings[i];
        const b = rings[j];
        if (!a || !b || !validRing(a) || !validRing(b)) continue;
        const A = bbox(a);
        const B = bbox(b);
        if (A.x1 < B.x0 || B.x1 < A.x0 || A.y1 < B.y0 || B.y1 < A.y0) continue;
        if (a.some((p) => inside(p, b)) || b.some((p) => inside(p, a))) {
          overlapping.add(i + 1);
          overlapping.add(j + 1);
        }
      }
  if (overlapping.size)
    findings.push({ kind: "overlap", shapes: [...overlapping], effect: "warns" });
  const areaNames = new Set(LEAVES.map((l) => world.areaOf[l].name.en.toLowerCase()));
  const byName = new Map<string, number[]>();
  features.forEach((f, i) => {
    const column = nameColumns.find((c) => typeof f.properties?.[c] === "string");
    const name = column ? String(f.properties![column]).trim() : "";
    if (!name) return;
    const key = name.toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), i + 1]);
  });
  for (const [key, shapes] of byName) {
    if (shapes.length > 1 || areaNames.has(key))
      findings.push({
        kind: "name_collision",
        shapes,
        effect: "warns",
        name: features[shapes[0]! - 1]!.properties![
          nameColumns.find((c) => typeof features[shapes[0]! - 1]!.properties?.[c] === "string")!
        ] as string,
      });
  }
  return { shapes: features.length, findings, projectionNeeded: false };
}

function sampleZip(world: World): Read {
  return {
    shapes: 48,
    projectionNeeded: true,
    findings: [
      { kind: "outside_jurisdiction", shapes: [7, 31, 44], effect: "blocks" },
      { kind: "invalid_geometry", shapes: [12, 19], effect: "blocks", fixable: "repair" },
      { kind: "overlap", shapes: [3, 4], effect: "warns" },
      {
        kind: "name_collision",
        shapes: [20, 21],
        effect: "warns",
        name: world.areaOf.b1.name.en,
      },
    ],
  };
}

/* ────────────────────────────────── the job ────────────────────────────────── */

const ext = (name: string) => name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";

const blocked = (findings: readonly BoundaryFinding[], repair: boolean) =>
  new Set(
    findings
      .filter((f) => f.effect === "blocks" && !(repair && f.fixable === "repair"))
      .flatMap((f) => f.shapes),
  );

function view(caller: Caller, rt: FixtureRuntime, job: StoredBoundaryImport): BoundaryImportJob {
  const { world, official } = caller;
  const now = rt.now();
  const reading = !job.discarded && !job.appliedSetId && now < job.startedAt + READ_MS;
  const gis = world.def.gis;
  const importable = {
    asIs: job.shapes - blocked(job.findings, false).size,
    repaired: job.shapes - blocked(job.findings, true).size,
  };
  const failed = job.failed ?? undefined;
  const status: BoundaryImportJob["status"] = job.discarded
    ? "discarded"
    : job.appliedSetId
      ? "applied"
      : reading
        ? "reading"
        : failed
          ? "failed"
          : job.findings.length
            ? "needs_you"
            : "ready";
  return {
    importId: job.importId,
    fileId: job.fileId,
    fileName: job.fileName,
    status,
    revision: revisionOf(rt.state, `boundaryimport:${job.importId}`),
    startedAt: iso(job.startedAt),
    ...(reading ? {} : { readAt: iso(job.startedAt + READ_MS) }),
    ...(failed && !reading ? { failed } : {}),
    shapes: reading ? 0 : job.shapes,
    importable: reading ? { asIs: 0, repaired: 0 } : importable,
    findings: reading ? [] : job.findings,
    projectionNeeded: job.projectionNeeded,
    options: {
      nameColumns: [gis.nameColumn, "NAME", "ID"],
      projections: gis.projections,
      usualProjection: gis.usualProjection,
    },
    ...(job.appliedSetId ? { appliedSetId: job.appliedSetId } : {}),
    ...(reading ? { retryAfterSeconds: 1 } : {}),
    can: {
      apply: official.can.manageSettings && (status === "ready" || status === "needs_you"),
      discard: official.can.manageSettings && status !== "discarded" && status !== "applied",
    },
  };
}

function jobOf(rt: FixtureRuntime, importId: string): StoredBoundaryImport {
  const job = opsOf(rt).boundaryImports.find((j) => j.importId === importId);
  if (!job) throw new ApiError("not_found", "Not found.");
  return job;
}

export function boundaryImportFixture(rt: FixtureRuntime): BoundaryImportApi {
  return {
    startBoundaryImport: ({ fileId, idempotencyKey }) =>
      rt.write("startBoundaryImport", idempotencyKey, () => {
        const caller = manager(rt);
        const { world } = caller;
        const file = claimFile(rt, fileId, officialUploader(caller), ["boundary_import"], "fileId");
        const gis = world.def.gis;
        const names = [gis.nameColumn, "NAME", "ID"];
        let read: Read;
        if (ext(file.name) === ".zip") read = sampleZip(world);
        else {
          const bytes = objectStoreOf(rt).bytesOf(file.id);
          // After a reload the bytes are gone: the record answers as a plain sample file.
          read = bytes
            ? readGeojson(world, bytes, names)
            : { shapes: 45, findings: [], projectionNeeded: false };
        }
        const ops = opsOf(rt);
        const job: StoredBoundaryImport = {
          importId: `bim_${ops.boundaryImports.length + 1}`,
          fileId: file.id,
          fileName: file.name,
          startedAt: rt.now(),
          by: caller.official.key,
          shapes: read.shapes,
          findings: read.findings,
          importable: read.shapes,
          discarded: false,
          appliedSetId: null,
          appliedAt: null,
          projectionNeeded: read.projectionNeeded,
          failed: read.failed ?? null,
        };
        ops.boundaryImports.push(job);
        attachFiles(rt, `boundaryimport:${job.importId}`, [file.id]);
        return view(caller, rt, job);
      }),

    getBoundaryImport: ({ importId }) =>
      rt.read("getBoundaryImport", () => view(manager(rt), rt, jobOf(rt, importId))),

    applyBoundaryImport: ({ importId, nameColumn, projection, repair, revision, idempotencyKey }) =>
      rt.write("applyBoundaryImport", idempotencyKey, (): BoundarySet => {
        const caller = manager(rt);
        const { world } = caller;
        const job = jobOf(rt, importId);
        const record = `boundaryimport:${job.importId}`;
        checkRevision(rt.state, record, revision);
        const state = view(caller, rt, job).status;
        if (state === "reading") throw refused("The file is still being read.", "still_reading");
        if (state === "failed") throw refused("This file could not be read.", "file_failed");
        if (state === "applied") throw refused("This import was applied.", "already_applied");
        if (state === "discarded") throw refused("This import was discarded.", "already_discarded");
        const gis = world.def.gis;
        if (![gis.nameColumn, "NAME", "ID"].includes(nameColumn))
          throw new ApiError("invalid_argument", "Some fields need another look.", [
            { field: "nameColumn", message: "Choose the column names come from." },
          ]);
        if (job.projectionNeeded && !gis.projections.some((p) => p.id === projection))
          throw refused("Choose the projection of this file.", "projection_needed");
        const shapes = job.shapes - blocked(job.findings, repair === true).size;
        const admin = adminOf(rt);
        const stored: StoredBoundarySet = {
          id: `bnd_${admin.boundaries.length + 1}_${shapes}`,
          fileName: job.fileName,
          shapes,
          at: LOCAL_NOW,
          by: caller.official.key,
          fileId: job.fileId,
        };
        admin.boundaries.push(stored);
        attachFiles(rt, `boundary:${stored.id}`, [job.fileId]);
        job.appliedSetId = stored.id;
        job.appliedAt = rt.now();
        bumpRevision(rt.state, record);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "applied_boundary_import", params: { shapes } },
          academy: "all",
        });
        return {
          id: stored.id,
          fileName: stored.fileName,
          shapes,
          importedAt: world.at(stored.at),
          by: world.officialRef(stored.by),
          fileId: job.fileId,
        };
      }),

    discardBoundaryImport: ({ importId, idempotencyKey }) =>
      rt.write("discardBoundaryImport", idempotencyKey, () => {
        const caller = manager(rt);
        const job = jobOf(rt, importId);
        if (job.appliedSetId) throw refused("This import was applied.", "already_applied");
        if (!job.discarded) {
          job.discarded = true;
          attachFiles(rt, `boundaryimport:${job.importId}`, []);
          bumpRevision(rt.state, `boundaryimport:${job.importId}`);
          recordAudit(rt, caller, LOCAL_NOW, {
            kind: "settings",
            what: { key: "discarded_boundary_import" },
            academy: "all",
          });
        }
        return view(caller, rt, job);
      }),
  };
}
