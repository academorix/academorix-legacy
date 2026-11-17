import type { OversightApi } from "../contracts/api";
import type { ExportJob, ExportsApi, ExportState, RequestExportInput } from "../contracts/exports";
import type { ShareOpening } from "../contracts/academy-side";
import {
  EXPORT_RETENTION_SECONDS,
  EXPORT_SURFACES,
  EXPORT_SURFACE_IDS,
  MAX_OPEN_EXPORTS,
  REPORT_EXPORT_FILTERS,
  type ExportSurfaceId,
} from "../contracts/exports";
import { DOWNLOAD_URL_SECONDS } from "../contracts/files";
import type { ReportCard, ReportCell, ReportFormat } from "../contracts/reports";
import { ApiError } from "../core/errors";
import { sha256Hex } from "../core/sha256";
import { collectMembers } from "./access";
import { openingsForExport } from "./academy-side";
import { adminOf, recordAudit } from "./admin-state";
import { LOCAL_NOW, LOCAL_TODAY } from "./base";
import {
  assertExportable,
  CONTENT_TYPES,
  EXTENSIONS,
  fileBytes,
  humanise,
  rowCount,
  suppressionOf,
  type CellContext,
  type ExportBlock,
  type ExportCell,
  type ExportTable,
} from "./exports-table";
import { filesOf, nextId, objectStoreOf, type StoredExportJob } from "./files-data";
import type { Caller, FixtureRuntime } from "./runtime";
import { surfaceExportOf } from "./surface-exports";

/*
 * EXPORTS domain on sample data (docs/specs/oversight-api.md, "Files and exports"). A job is
 * decided when it is requested: the fixture builds the table from the very reads the screens make
 * (so it is cut to the caller's reach and suppressed exactly as on screen), guards it, makes the
 * bytes and keeps them in its object store; the job then walks `queued`, `running`, `ready` on
 * the fixture's clock. After a reload the bytes are gone and are built again when downloaded.
 */

/** How long a job waits to start, and how long it runs, on the fixture's clock. */
export const QUEUED_MS = 600;
export const RUNNING_MS = 1400;

const invalid = (field: string, message: string, reason: string) =>
  new ApiError("invalid_argument", message, [{ field, message }], reason);

const text = (t: string): ExportCell => ({ kind: "text", text: t });
const num = (n: number): ExportCell => ({ kind: "number", n });
const none: ExportCell = { kind: "none" };
const orNone = (cell: ExportCell | null | undefined): ExportCell => cell ?? none;

const col = (id: string, children = false) => ({
  id,
  label: humanise(id),
  ...(children ? { children: true } : {}),
});

/* ───────────────────────────────── the surfaces ───────────────────────────────── */

type Filters = Readonly<Record<string, unknown>>;
const str = (f: Filters, k: string): string | undefined =>
  typeof f[k] === "string" ? (f[k] as string) : undefined;

/** What the overview is asked for: the figures of the page's own period and scope. */
const overviewQuery = (f: Filters) => ({
  scope: str(f, "scope"),
  period: str(f, "period") as never,
});

interface Ctx extends CellContext {
  api: OversightApi;
  filters: Filters;
  caller: Caller;
}

/** A list read page by page until it has no next page. */
async function allPages<T>(
  read: (cursor: string | undefined) => Promise<{ items: readonly T[]; nextCursor?: string }>,
  limit: number,
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && out.length <= limit);
  return out;
}

const SURFACES: Record<ExportSurfaceId, (c: Ctx) => Promise<ExportTable>> = {
  async export_register(c) {
    const rows = await allPages(
      (cursor) =>
        c.api.listAcademies({
          limit: 100,
          cursor,
          q: str(c.filters, "q"),
          scope: str(c.filters, "scope"),
          sport: str(c.filters, "sport") as never,
          band: str(c.filters, "band") as never,
          licenceStatus: str(c.filters, "licenceStatus") as never,
          reportsThrough: str(c.filters, "reportsThrough") as never,
        }),
      Infinity,
    );
    return {
      title: "Register",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_register.columns.map((id) => col(id, id === "athletes")),
          rows: rows.map((r) => [
            text(r.academy.name.en),
            text(r.licence.number),
            text(humanise(r.licence.status)),
            r.licence.validTo ? { kind: "date", date: r.licence.validTo } : none,
            text(humanise(r.band)),
            r.score === null ? none : num(r.score),
            { kind: "office", id: r.officeId },
            r.athletes ? { kind: "count", value: r.athletes } : none,
            num(r.openFindings),
            num(r.correctiveOverdue),
          ]),
        },
      ],
    };
  },

  async export_overview(c) {
    const d = await c.api.getOverview(overviewQuery(c.filters));
    const rows: ExportCell[][] = [];
    const sec = (s: string, measure: string, value: ExportCell) =>
      rows.push([text(s), text(measure), value]);
    for (const r of d.bySport) {
      const label = r.sport ? humanise(r.sport) : "More sports";
      sec("Participation by sport", label, { kind: "count", value: r.athletes });
      sec("Participation by sport", `${label}, share`, { kind: "rate", value: r.share });
    }
    for (const r of d.byAge) {
      sec("Participation by age", humanise(r.band), { kind: "count", value: r.athletes });
      sec("Participation by age", `${humanise(r.band)}, share`, { kind: "rate", value: r.share });
    }
    sec("Participation by gender", "Girls", { kind: "count", value: d.byGender.girls });
    sec("Participation by gender", "Boys", { kind: "count", value: d.byGender.boys });
    const s = d.safety;
    sec("Safety", "Incidents", { kind: "safety", value: s.incidents.total });
    sec("Safety", "Signed off in time", { kind: "rate", value: s.signedOffInTime });
    sec("Safety", "Sessions within ratio", { kind: "rate", value: s.sessionsWithinRatio });
    sec("Safety", "Concerns raised, 30 days", { kind: "safety", value: s.concernsRaised30Days });
    sec("Safety", "Referrals made", { kind: "safety", value: s.referrals.made });
    return {
      title: "Overview",
      blocks: [
        {
          columns: [col("section"), col("measure"), col("value", true)],
          rows,
        },
      ],
    };
  },

  async export_national(c) {
    const d = await c.api.getNational();
    const line = (name: string, o: typeof d.total): ExportCell[] => [
      text(name),
      num(o.academies),
      num(o.scored),
      num(o.median),
      num(o.bands.meets),
      num(o.bands.improving),
      num(o.bands.below),
      num(o.bands.provisional),
      num(o.lateReports),
      num(o.correctiveOverdue),
      num(o.openCases),
    ];
    return {
      title: "National view",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_national.columns.map((id) => col(id)),
          rows: [...d.offices.map((o) => line(c.officeName(o.officeId), o)), line("All", d.total)],
        },
      ],
    };
  },

  async export_compare(c) {
    const ids = c.filters.academyIds;
    if (!Array.isArray(ids) || ids.length < 1)
      throw invalid("filters.academyIds", "Choose the academies to compare.", "invalid_filter");
    const d = await c.api.getCompare({ academyIds: ids.map(String) });
    const columns = [col("measure"), ...d.columns.map((a, i) => col(`academy_${i + 1}`, true))];
    const labels = (f: (a: (typeof d.columns)[number]) => ExportCell): ExportCell[] =>
      d.columns.map(f);
    return {
      title: "Compare",
      blocks: [
        {
          columns: columns.map((k, i) =>
            i === 0 ? k : { ...k, label: d.columns[i - 1]!.academy.name.en },
          ),
          rows: [
            [text("Band"), ...labels((a) => text(humanise(a.band)))],
            [text("Score"), ...labels((a) => (a.score === null ? none : text(String(a.score))))],
            [text("Licence"), ...labels((a) => text(humanise(a.licence.status)))],
            [
              text("Athletes"),
              ...labels((a) => (a.athletes ? { kind: "count", value: a.athletes } : none)),
            ],
            [
              text("Staff verified"),
              ...labels((a) => (a.staff ? { kind: "rate", value: a.staff.rate } : none)),
            ],
            [
              text("Incidents signed off in time"),
              ...labels((a) => ({ kind: "rate", value: a.safety.signedOff })),
            ],
            [
              text("Corrective actions overdue"),
              ...labels((a) => text(String(a.findings.correctiveOverdue))),
            ],
          ],
        },
      ],
    };
  },

  async export_corrective(c) {
    const rows = await allPages(
      (cursor) =>
        c.api.listCorrectiveActions({
          limit: 100,
          cursor,
          q: str(c.filters, "q"),
          scope: str(c.filters, "scope"),
          severity: str(c.filters, "severity") as never,
          status: str(c.filters, "status") as never,
          inspectorId: str(c.filters, "inspectorId"),
        }),
      Infinity,
    );
    return {
      title: "Corrective actions",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_corrective.columns.map((id) => col(id)),
          rows: rows.map((r) => [
            text(r.number),
            text(humanise(r.title.key)),
            text(r.academy.name.en),
            { kind: "office", id: r.officeId },
            text(humanise(r.severity)),
            { kind: "date", date: r.raisedOn },
            { kind: "date", date: r.replyBy },
            text(humanise(r.status)),
            text(r.inspector.name.en),
          ]),
        },
      ],
    };
  },

  async export_safeguarding(c) {
    const d = await c.api.getSafeguarding({ scope: str(c.filters, "scope") });
    const line = (
      office: ExportCell,
      r: (typeof d.byOffice)[number] | ({ academies: number } & typeof d.kpis),
    ): ExportCell[] => [
      office,
      num(r.academies),
      { kind: "safety", value: r.concernsRaised30Days },
      r.triage ? { kind: "rate", value: r.triage.rate } : none,
      r.triageOverdueNow ? { kind: "safety", value: r.triageOverdueNow } : none,
      { kind: "safety", value: r.referrals30Days },
      text(`${r.namedLead.withLead} of ${r.namedLead.of}`),
      { kind: "percent", pct: r.training.pct },
    ];
    return {
      title: "Safeguarding",
      countsAndTimesOnly: true,
      blocks: [
        {
          columns: EXPORT_SURFACES.export_safeguarding.columns.map((id) => col(id)),
          rows: [
            ...d.byOffice.map((r) => line({ kind: "office", id: r.officeId }, r)),
            ...(d.byOffice.length > 1
              ? [line(text("All"), { ...d.kpis, academies: d.kpis.namedLead.of })]
              : []),
          ],
        },
      ],
    };
  },

  async export_rulebook(c) {
    const d = await c.api.getRulebook();
    return {
      title: "Rulebook",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_rulebook.columns.map((id) => col(id)),
          rows: d.rules.map((r) => [
            text(r.id),
            text(humanise(r.titleKey)),
            num(r.standards),
            num(r.version),
            { kind: "date", date: r.since },
            num(r.appliesTo.academies),
            text(humanise(r.status)),
          ]),
        },
      ],
    };
  },

  async export_roles(c) {
    const members = await collectMembers(c.api, {
      state: str(c.filters, "state") as never,
      source: str(c.filters, "source") as never,
      q: str(c.filters, "q"),
    });
    return {
      title: "Officials and roles",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_roles.columns.map((id) => col(id)),
          rows: members.map((o) => [
            text(o.official.name.en),
            text(humanise(o.role)),
            text(o.extraRoles.map(humanise).join(", ")),
            o.reach.kind === "office"
              ? { kind: "office", id: o.reach.officeId }
              : text(humanise(o.reach.kind)),
            text(humanise(o.status)),
            o.lastActiveAt ? { kind: "date", date: o.lastActiveAt.slice(0, 10) } : none,
          ]),
        },
      ],
    };
  },

  async export_approvals(c) {
    const d = await c.api.getApprovals();
    return {
      title: "Approval chains",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_approvals.columns.map((id) => col(id)),
          rows: d.chains.map((x) => [
            text(humanise(x.action)),
            text(x.steps.map(humanise).join(" > ")),
            num(x.differentPeople),
          ]),
        },
      ],
    };
  },

  async export_overview_offices(c) {
    const d = await c.api.getOverview(overviewQuery(c.filters));
    const bins = ["30", "40", "50", "60", "70", "80", "90"];
    return {
      title: "Scores by office",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_overview_offices.columns.map((id) => col(id)),
          rows: d.scoresByOffice.map((o) => [
            { kind: "office", id: o.officeId },
            num(o.academies),
            num(o.scored),
            num(o.median),
            ...bins.map((_, i) => num(o.histogram[i] ?? 0)),
          ]),
        },
      ],
    };
  },

  async export_overview_trend(c) {
    const d = await c.api.getOverview(overviewQuery(c.filters));
    return {
      title: "Median score by month",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_overview_trend.columns.map((id) => col(id)),
          rows: d.trend.map((p) => [
            { kind: "date", date: p.month },
            num(p.median),
            p.packChange ? text(p.packChange) : none,
          ]),
        },
      ],
    };
  },

  async export_bands(c) {
    const d = await c.api.getOverview(overviewQuery(c.filters));
    const b = d.bands;
    return {
      title: "Bands of academies",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_bands.columns.map((id) => col(id)),
          rows: [
            ...(["meets", "improving", "below", "provisional"] as const).map((k) => [
              text(humanise(k)),
              num(b[k]),
            ]),
            [text("Total"), num(b.meets + b.improving + b.below + b.provisional)],
          ],
        },
      ],
    };
  },

  async export_contract(c) {
    const p = await c.api.getPlan();
    const q = p.quote;
    const money = (minor: number) => `${p.currency} ${(minor / 100).toFixed(2)}`;
    const band = p.bands.find((b) => b.id === p.band);
    const lines: [string, string][] = [
      ["Reference", q.reference],
      ["Valid until", q.validTo],
      ["Academies overseen", String(p.academies)],
      ["Band, up to", band ? String(band.upTo) : ""],
      ["Term, months", String(p.contract.termMonths)],
      ["Officials", String(p.contract.officials)],
      ["Offices", String(p.contract.offices)],
      ["Annual fee", money(q.annualMinor)],
      ["Set-up", money(q.setupMinor)],
      ["Hosting", q.hostingMinor === null ? "Included" : money(q.hostingMinor)],
      [`VAT, ${q.vatPercent}%`, money(q.vatMinor)],
      ["First year", money(q.firstYearMinor)],
    ];
    return {
      title: "Plan and contract",
      blocks: [
        {
          columns: EXPORT_SURFACES.export_contract.columns.map((id) => col(id)),
          rows: lines.map(([item, value]) => [text(item), text(value)]),
        },
      ],
    };
  },
};

/** A report's cell as an export cell: the same typed cells, with the office and academy words. */
const reportCell = (cell: ReportCell): ExportCell => cell;

/** A report of the catalogue: its figures, then each of its tables. */
async function reportTable(c: Ctx, reportId: string): Promise<ExportTable> {
  if (reportId === "minister_monthly") {
    const m = await c.api.getMinisterReport();
    return {
      title: "Minister's monthly report",
      blocks: [
        {
          columns: [col("measure"), col("value")],
          rows: [
            [text("Academies"), num(m.headline.academies)],
            [text("Licensed"), num(m.headline.licensed)],
            [text("Athletes"), { kind: "count", value: m.headline.athletes } as ExportCell],
            [text("Staff verified"), { kind: "percent", pct: m.headline.staffVerifiedPct }],
            [text("Median score"), num(m.headline.medianScore)],
          ],
        },
      ],
    };
  }
  const doc = await c.api.getReport({ reportId, scope: str(c.filters, "scope") });
  const blocks: ExportBlock[] = [];
  if (doc.figures.length)
    blocks.push({
      heading: "Headline figures",
      columns: [col("measure"), col("value")],
      rows: doc.figures.map((f) => [text(humanise(f.labelKey)), reportCell(f.value)]),
    });
  for (const s of doc.sections)
    blocks.push({
      heading: humanise(s.titleKey),
      // A report's cells are typed (`count` and `rate` for children, `number` for adults and
      // academies), so its columns need no flag: the guard checks every count.
      columns: s.columns.map((k) => ({ id: k.id, label: humanise(k.labelKey) })),
      rows: s.rows.map((r) => r.cells.map(reportCell)),
    });
  return { title: humanise(reportId), blocks };
}

/** A sentence the server chose (`AcademyLine`) as the words of a file: its key without the prefix, then what it was about. */
const lineText = (line: ShareOpening["what"], prefix: string): string => {
  const params = Object.values(line.params ?? {}).map(String);
  const base = humanise(line.key.replace(new RegExp(`^${prefix}_`), ""));
  return params.length && line.key === "opening_request_view"
    ? `${base}, ${params.join(", ")}`
    : base;
};

/**
 * The academy's log of openings as a table: adults only (the officials who opened, their role and office),
 * the time, what kind of record and why. Never a child, a named record's content or a figure about children.
 */
function openingsTable(rows: readonly ShareOpening[]): ExportTable {
  return {
    title: "Openings of the academy's records",
    blocks: [
      {
        columns: ["official", "role", "office", "when", "what", "reason"].map((id) => col(id)),
        rows: rows.map((o) => [
          text(o.official.name.en),
          text(humanise(o.official.role)),
          o.official.office ? text(o.official.office.en) : none,
          text(`${o.at.slice(0, 10)} ${o.at.slice(11, 16)}`),
          text(lineText(o.what, "opening")),
          text(lineText(o.reason, "reason")),
        ]),
      },
    ],
  };
}

/* ─────────────────────────────────── the job ─────────────────────────────────── */

const stateOf = (rt: FixtureRuntime, job: StoredExportJob): ExportState => {
  if (job.cancelledAt !== undefined) return "cancelled";
  const age = rt.now() - job.requestedAt;
  if (age < QUEUED_MS) return "queued";
  if (age < QUEUED_MS + RUNNING_MS) return "running";
  if (!job.outcome.ok) return "failed";
  return age >= QUEUED_MS + RUNNING_MS + EXPORT_RETENTION_SECONDS * 1000 ? "expired" : "ready";
};

function view(rt: FixtureRuntime, job: StoredExportJob): ExportJob {
  const state = stateOf(rt, job);
  const readyAt = job.requestedAt + QUEUED_MS + RUNNING_MS;
  const waiting = state === "queued" || state === "running";
  return {
    exportId: job.id,
    surface: job.surface,
    format: job.format,
    state,
    ...(state === "failed" && !job.outcome.ok ? { reason: job.outcome.reason } : {}),
    requestedAt: new Date(job.requestedAt).toISOString(),
    suppression: job.outcome.ok ? job.outcome.suppression : null,
    ...(state === "ready" && job.outcome.ok
      ? {
          file: job.outcome.file,
          expiresAt: new Date(readyAt + EXPORT_RETENTION_SECONDS * 1000).toISOString(),
        }
      : {}),
    etag: `W/"${job.id}:${state}"`,
    ...(waiting
      ? {
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((job.requestedAt + QUEUED_MS + RUNNING_MS - rt.now()) / 1000),
          ),
        }
      : {}),
  };
}

/** The export's line in the record of exports gains the job's state (additive fields). */
export function exportLineFields(
  rt: FixtureRuntime,
  jobId: string | undefined,
): { exportId?: string; state?: ExportState; expiresAt?: string } {
  const job = jobId ? filesOf(rt).exports[jobId] : undefined;
  if (!job) return {};
  const v = view(rt, job);
  return {
    exportId: v.exportId,
    state: v.state,
    ...(v.expiresAt ? { expiresAt: v.expiresAt } : {}),
  };
}

interface Prepared {
  table: ExportTable;
  bytes: Uint8Array;
  fileName: string;
  contentType: string;
  suppression: { underFloor: number; hidden: number } | null;
  childrenFigures: boolean;
  rows: number;
}

export function exportsFixture(rt: FixtureRuntime, reads: () => OversightApi): ExportsApi {
  const own = (id: string): StoredExportJob => {
    const job = filesOf(rt).exports[id];
    // An academy's own export is that academy's only: the viewer of the academy side asks for it.
    if (job?.academy !== undefined) {
      if (
        job.academy !== rt.state.academySide.viewer.academy ||
        job.authorityId !== rt.world().authority.id
      )
        throw new ApiError("not_found", "Not found.");
      return job;
    }
    const me = rt.caller();
    if (!job || job.by !== me.official.id || job.authorityId !== me.world.authority.id)
      throw new ApiError("not_found", "Not found.");
    return job;
  };

  /** What the academy's own file needs from the world: the floor and the offices' names. */
  const academyContext = (): CellContext => {
    const world = rt.world();
    return {
      floor: Math.max(6, world.profile.minCount),
      officeName: (id) =>
        world.profile.organisation.offices.find((o) => o.id === id)?.name.en ?? humanise(id),
    };
  };

  /** The academy's log of openings, whole, guarded and made into the file's bytes. */
  const prepareOpenings = (input: { linkId?: string; format: ReportFormat }): Prepared => {
    if (input.format !== "csv")
      throw invalid("format", "This is made as a CSV file.", "unsupported_format");
    const ctx = academyContext();
    const table = openingsTable(openingsForExport(rt, input.linkId));
    assertExportable(table, ctx.floor);
    const p: Prepared = {
      table,
      bytes: new Uint8Array(0),
      fileName: `academy_openings-${LOCAL_TODAY.replaceAll("-", "")}.csv`,
      contentType: CONTENT_TYPES.csv,
      suppression: null,
      childrenFigures: false,
      rows: rowCount(table),
    };
    return { ...p, bytes: fileBytes(table, "csv", ctx) };
  };

  const contextOf = (caller: Caller, filters: Filters): Ctx => {
    const { world } = caller;
    return {
      api: reads(),
      filters,
      caller,
      floor: Math.max(6, world.profile.minCount),
      officeName: (id) =>
        world.profile.organisation.offices.find((o) => o.id === id)?.name.en ?? humanise(id),
    };
  };

  /** What a request is about: the surface's rules, or the catalogue card of a report. */
  async function surfaceOf(
    caller: Caller,
    surface: string,
    api: OversightApi,
  ): Promise<{ formats: readonly ReportFormat[]; childrenFigures: boolean; card?: ReportCard }> {
    if ((EXPORT_SURFACE_IDS as readonly string[]).includes(surface)) {
      const seed = surfaceExportOf(surface)!;
      return { formats: seed.formats, childrenFigures: seed.childrenFigures };
    }
    const catalogue = await api.listReports();
    const card = [...catalogue.groups.flatMap((g) => g.reports), ...catalogue.composed].find(
      (r) => r.id === surface,
    );
    if (!card)
      throw invalid("surface", "Choose a surface or a report to export.", "unknown_surface");
    if (card.locked)
      throw new ApiError("permission_denied", "This report is for the safeguarding lead.");
    void caller;
    return { formats: card.formats, childrenFigures: card.childrenFigures, card };
  }

  /** Validates a request, builds the table (cut and suppressed as on screen), guards it, makes the bytes. */
  async function prepare(input: RequestExportInput, caller: Caller): Promise<Prepared> {
    const api = reads();
    const { world, official } = caller;
    // The contract summary is for whoever may read the plan (the read itself says no to anyone else).
    if (!official.can.exportReports && input.surface !== "export_contract")
      throw new ApiError("permission_denied", "Your role cannot export.");
    if (typeof input.surface !== "string" || !input.surface)
      throw invalid("surface", "Choose a surface or a report to export.", "unknown_surface");
    const about = await surfaceOf(caller, input.surface, api);
    if (!about.formats.includes(input.format))
      throw invalid("format", "This is not made in that format.", "unsupported_format");
    const info = (EXPORT_SURFACES as Record<string, (typeof EXPORT_SURFACES)[ExportSurfaceId]>)[
      input.surface
    ];
    const filters = input.filters ?? {};
    // A surface's own filters, or the ones a catalogue report honours (`REPORT_EXPORT_FILTERS`).
    const allowed = info?.filters ?? REPORT_EXPORT_FILTERS[input.surface] ?? [];
    for (const k of Object.keys(filters))
      if (!allowed.includes(k))
        throw invalid(`filters.${k}`, "This surface has no such filter.", "unknown_filter");
    if (input.columns !== undefined) {
      const known = info?.columns ?? [];
      if (!Array.isArray(input.columns) || !input.columns.length)
        throw invalid("columns", "Choose at least one column.", "unknown_column");
      for (const k of input.columns)
        if (!known.includes(k))
          throw invalid("columns", "This surface has no such column.", "unknown_column");
    }
    const language = input.language ?? world.profile.languages[0]!;
    if (!world.profile.languages.includes(language))
      throw invalid("language", "Choose a language the authority works in.", "unknown_language");

    const ctx = contextOf(caller, filters);
    let table = info
      ? await SURFACES[input.surface as ExportSurfaceId](ctx)
      : await reportTable(ctx, input.surface);
    if (input.columns && table.blocks.length === 1) {
      const block = table.blocks[0]!;
      const order = input.columns.map((id) => block.columns.findIndex((c) => c.id === id));
      table = {
        ...table,
        blocks: [
          {
            ...block,
            columns: order.map((i) => block.columns[i]!),
            rows: block.rows.map((r) => order.map((i) => r[i]!)),
          },
        ],
      };
    }
    assertExportable(table, ctx.floor);
    const day = LOCAL_TODAY.replaceAll("-", "");
    return {
      table,
      bytes: new Uint8Array(0),
      fileName: `${input.surface.replace(/^export_/, "")}-${day}.${EXTENSIONS[input.format]}`,
      contentType: CONTENT_TYPES[input.format],
      suppression:
        about.childrenFigures || about.card?.childrenFigures ? suppressionOf(table) : null,
      childrenFigures: about.childrenFigures,
      rows: rowCount(table),
    };
  }

  const bytesFor = (p: Prepared, format: ReportFormat, ctx: CellContext) =>
    fileBytes(p.table, format, ctx);

  const ctxOfCaller = (caller: Caller): CellContext => contextOf(caller, {});

  return {
    requestExport: async (input) => {
      const caller = rt.caller();
      // A sensitive surface (staff, safeguarding) asks for a fresh second factor first, as every
      // call of `OVERSIGHT_STEP_UP` does; the demo's default counts a sign-in as fresh.
      if (
        (EXPORT_SURFACES as Record<string, { sensitive: boolean } | undefined>)[input?.surface]
          ?.sensitive
      )
        rt.requireStepUpFor("export_sensitive");
      let built: Prepared | { failed: "too_many_rows" | "suppression_violation" };
      try {
        const p = await prepare(input, caller);
        built =
          p.rows > rt.exportMaxRows
            ? { failed: "too_many_rows" }
            : { ...p, bytes: bytesFor(p, input.format, ctxOfCaller(caller)) };
      } catch (e) {
        if (e instanceof ApiError && e.reason === "suppression_violation")
          built = { failed: "suppression_violation" };
        else throw e;
      }
      return rt.write("requestExport", input.idempotencyKey, () => {
        const me = rt.caller();
        const files = filesOf(rt);
        const now = rt.now();
        const open = Object.values(files.exports).filter(
          (j) => j.by === me.official.id && ["queued", "running"].includes(stateOf(rt, j)),
        );
        if (open.length >= MAX_OPEN_EXPORTS)
          throw new ApiError(
            "resource_exhausted",
            "Too many exports are being made. Wait for one to finish.",
            [],
            "too_many_exports",
            undefined,
            Math.max(1, Math.ceil((QUEUED_MS + RUNNING_MS) / 1000)),
          );
        const id = nextId(rt, "exp");
        const job: StoredExportJob = {
          id,
          surface: input.surface,
          format: input.format,
          filters: { ...input.filters },
          ...(input.columns ? { columns: [...input.columns] } : {}),
          language: input.language ?? me.world.profile.languages[0]!,
          by: me.official.id,
          authorityId: me.world.authority.id,
          requestedAt: now,
          outcome:
            "failed" in built
              ? { ok: false, reason: built.failed }
              : {
                  ok: true,
                  file: {
                    name: built.fileName,
                    size: built.bytes.length,
                    contentType: built.contentType,
                    sha256: sha256Hex(built.bytes),
                    rows: built.rows,
                  },
                  suppression: built.suppression,
                },
        };
        files.exports[id] = job;
        if (!("failed" in built)) objectStoreOf(rt).put(id, built.bytes);

        // The record of exports and the audit log: the same lines a recorded export writes.
        rt.state.reportExports = [
          ...rt.state.reportExports,
          {
            reportId: input.surface,
            format: input.format,
            by: me.official.key,
            at: LOCAL_NOW,
            suppression: job.outcome.ok ? job.outcome.suppression : null,
            jobId: id,
          },
        ];
        const surface = surfaceExportOf(input.surface);
        const exportLines = adminOf(rt).auditLog.filter((l) => l.kind === "export").length;
        recordAudit(rt, me, LOCAL_NOW, {
          kind: "export",
          what: {
            key: "exported_report",
            params: { report: input.surface, format: input.format.toUpperCase() },
          },
          detail: {
            key: surface?.countsAndTimesOnly
              ? "export_counts_and_times"
              : "failed" in built || built.childrenFigures
                ? "export_small_cells_cut"
                : "export_no_children",
          },
          academy: "all",
          reference: `EXP-2026-${String(221 + exportLines).padStart(4, "0")}`,
        });
        return view(rt, job);
      });
    },

    requestOpeningsExport: async (input) => {
      const p = prepareOpenings(input);
      return rt.write("requestOpeningsExport", input.idempotencyKey, () => {
        const world = rt.world();
        const academy = rt.state.academySide.viewer.academy;
        const files = filesOf(rt);
        const open = Object.values(files.exports).filter(
          (j) => j.academy === academy && ["queued", "running"].includes(stateOf(rt, j)),
        );
        if (open.length >= MAX_OPEN_EXPORTS)
          throw new ApiError(
            "resource_exhausted",
            "Too many exports are being made. Wait for one to finish.",
            [],
            "too_many_exports",
            undefined,
            Math.max(1, Math.ceil((QUEUED_MS + RUNNING_MS) / 1000)),
          );
        const id = nextId(rt, "exp");
        const job: StoredExportJob = {
          id,
          surface: "academy_openings",
          format: input.format,
          filters: input.linkId ? { linkId: input.linkId } : {},
          language: world.profile.languages[0]!,
          by: `academy:${academy}`,
          academy,
          authorityId: world.authority.id,
          requestedAt: rt.now(),
          outcome: {
            ok: true,
            file: {
              name: p.fileName,
              size: p.bytes.length,
              contentType: p.contentType,
              sha256: sha256Hex(p.bytes),
              rows: p.rows,
            },
            suppression: null,
          },
        };
        files.exports[id] = job;
        objectStoreOf(rt).put(id, p.bytes);
        return view(rt, job);
      });
    },

    getExport: ({ exportId }) => rt.read("getExport", () => view(rt, own(exportId))),

    createExportDownload: async ({ exportId, idempotencyKey }) => {
      const job = own(exportId);
      const academy = job.academy !== undefined;
      const caller = academy ? null : rt.caller();
      // After a reload the demo has the job and not its bytes: make the file again.
      if (
        job.outcome.ok &&
        stateOf(rt, job) === "ready" &&
        !objectStoreOf(rt).bytesOf(job.id) &&
        academy
      ) {
        const linkId = typeof job.filters.linkId === "string" ? job.filters.linkId : undefined;
        objectStoreOf(rt).put(job.id, prepareOpenings({ linkId, format: job.format }).bytes);
      } else if (
        caller &&
        job.outcome.ok &&
        stateOf(rt, job) === "ready" &&
        !objectStoreOf(rt).bytesOf(job.id)
      ) {
        const p = await prepare(
          {
            surface: job.surface,
            format: job.format,
            filters: job.filters as RequestExportInput["filters"],
            columns: job.columns,
            language: job.language,
            idempotencyKey,
          },
          caller,
        );
        objectStoreOf(rt).put(job.id, bytesFor(p, job.format, ctxOfCaller(caller)));
      }
      return rt.write("createExportDownload", idempotencyKey, () => {
        const j = own(exportId);
        const state = stateOf(rt, j);
        if (state !== "ready" || !j.outcome.ok)
          throw new ApiError(
            "failed_precondition",
            state === "expired" ? "The file was deleted after 24 hours." : "The file is not ready.",
            [],
            state === "queued" || state === "running" ? "not_ready" : state,
          );
        const signed = objectStoreOf(rt).sign("export", j.id, DOWNLOAD_URL_SECONDS);
        // The authority's audit log holds its officials' downloads; an academy's own file is its own record.
        if (j.academy === undefined)
          recordAudit(rt, rt.caller(), LOCAL_NOW, {
            kind: "export",
            what: {
              key: "downloaded_export",
              params: { report: j.surface, format: j.format.toUpperCase() },
            },
            academy: "all",
          });
        return {
          url: signed.url,
          method: "GET" as const,
          expiresAt: new Date(signed.expiresAt).toISOString(),
          lastsSeconds: DOWNLOAD_URL_SECONDS,
          fileName: j.outcome.file.name,
          contentType: j.outcome.file.contentType,
          size: j.outcome.file.size,
          sha256: j.outcome.file.sha256,
          exportId: j.id,
        };
      });
    },

    cancelExport: ({ exportId, idempotencyKey }) =>
      rt.write("cancelExport", idempotencyKey, () => {
        const job = own(exportId);
        const state = stateOf(rt, job);
        if (state === "cancelled") return view(rt, job);
        if (state !== "queued" && state !== "running")
          throw new ApiError(
            "failed_precondition",
            "The export has already finished.",
            [],
            "already_done",
          );
        job.cancelledAt = rt.now();
        objectStoreOf(rt).remove(job.id);
        if (job.academy === undefined)
          recordAudit(rt, rt.caller(), LOCAL_NOW, {
            kind: "export",
            what: { key: "cancelled_export", params: { report: job.surface } },
            academy: "all",
          });
        return view(rt, job);
      }),
  };
}
