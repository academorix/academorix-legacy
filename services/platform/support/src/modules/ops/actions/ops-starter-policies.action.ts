import { api, type Header } from "encore.dev/api";
import { identity, tenancy } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { capabilitiesOf, operatorWith } from "../../operator_roster/services/authority.service";
import { logOperatorAction, operatorFor } from "../../support/actions/operator-console.action";
import { validReason } from "../../support/functions/policy.function";

/*
 * Ops > Starter policies (HARDCODED-SCAN-PLAN move 6): the academies' starter terms, refund and
 * privacy texts as versioned records. Tenancy owns the records (`tenancy/starter-policies.ts`);
 * this is the operator's gate in front of it: every operator reads, the roster's
 * `platform_config` writes (a fresh second factor and a reason), and anyone without it gets
 * `not_found`. Counsel approves outside Ops: an operator records the approval (counsel's name and
 * a reference) and tenancy refuses it from the operator who last edited the text. Every write is
 * in the operator trail.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface OperatorStarterVersionWire {
  version: number;
  /** Names the exact text; send it back with an approval. */
  etag: string;
  status: "draft" | "approved";
  body: string;
  changeNote: string;
  draftedBy: string;
  draftedByName: string;
  draftedAt: string;
  approvedBy: string | null;
  approvedByName: string;
  approvedAt: string | null;
  counselName: string | null;
  counselReference: string | null;
}

export interface OperatorStarterKindWire {
  kind: "terms" | "refund" | "privacy";
  seed: string;
  draft: OperatorStarterVersionWire | null;
  active: OperatorStarterVersionWire | null;
  history: OperatorStarterVersionWire[];
}

export interface OperatorStarterPoliciesWire {
  notice: string;
  placeholders: string[];
  kinds: OperatorStarterKindWire[];
  /** The caller may write (roster `platform_config`); presentation only, the server re-checks. */
  canEdit: boolean;
}

type TenancyVersion = Awaited<
  ReturnType<typeof tenancy.opsStarterPolicies>
>["kinds"][number]["draft"];

/** Operators' names from identity's directory; unknown ids map to "". */
async function namesOf(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const { users } = await identity.userDirectory({ userIds: unique }).catch(() => ({ users: [] }));
  return new Map(users.map((u) => [u.userId, u.name]));
}

const versionOf = (
  v: NonNullable<TenancyVersion>,
  names: Map<string, string>,
): OperatorStarterVersionWire => ({
  ...v,
  draftedByName: names.get(v.draftedBy) ?? "",
  approvedByName: v.approvedBy ? (names.get(v.approvedBy) ?? "") : "",
});

async function listed(canEdit: boolean): Promise<OperatorStarterPoliciesWire> {
  const s = await tenancy.opsStarterPolicies();
  const all = s.kinds.flatMap((k) => [k.draft, ...k.history]).filter((v) => v !== null);
  const names = await namesOf(
    all.flatMap((v) => [v.draftedBy, ...(v.approvedBy ? [v.approvedBy] : [])]),
  );
  return {
    notice: s.notice,
    placeholders: [...s.placeholders],
    canEdit,
    kinds: s.kinds.map((k) => ({
      kind: k.kind,
      seed: k.seed,
      draft: k.draft ? versionOf(k.draft, names) : null,
      active: k.active ? versionOf(k.active, names) : null,
      history: k.history.map((v) => versionOf(v, names)),
    })),
  };
}

export const operatorStarterPolicies = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/starter-policies",
  },
  async (): Promise<OperatorStarterPoliciesWire> =>
    guard(async () => {
      const a = await operatorFor(false);
      return listed((await capabilitiesOf(a.userID)).includes("platform_config"));
    }),
);

interface DraftWrite extends Idem {
  kind: string;
  body: string;
  /** Why the text changes, 10 to 500 characters: kept with the version and in the operator trail. */
  changeNote: string;
}

export const saveOperatorStarterDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/starter-policies/:kind/draft",
  },
  async (req: DraftWrite): Promise<OperatorStarterVersionWire> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const note = validReason(req.changeNote);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `starterDraft:${a.userID}:${req.kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsSaveStarterDraft({
            kind: req.kind,
            body: req.body,
            changeNote: note,
            operatorId: a.userID,
          });
          // The trail names the kind and version and why; never the text itself.
          await logOperatorAction(
            a,
            null,
            "starter_policy.draft_saved",
            `${req.kind} version ${r.draft.version}: ${note}`,
            { key: `starter_policy.${req.kind}` },
          );
          return versionOf(r.draft, await namesOf([r.draft.draftedBy]));
        },
      );
    }),
);

interface DiscardWrite extends Idem {
  kind: string;
  reason: string;
}

export const discardOperatorStarterDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/starter-policies/:kind/discard",
  },
  async (req: DiscardWrite): Promise<{ discarded: boolean }> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const reason = validReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `starterDiscard:${a.userID}:${req.kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsDiscardStarterDraft({ kind: req.kind });
          if (r.discarded)
            await logOperatorAction(
              a,
              null,
              "starter_policy.draft_discarded",
              `${req.kind}: ${reason}`,
              { key: `starter_policy.${req.kind}` },
            );
          return r;
        },
      );
    }),
);

interface ApproveWrite extends Idem {
  kind: string;
  /** The draft version the operator was looking at. */
  version: number;
  /** The text's etag the operator was looking at: an edit since is refused. */
  etag: string;
  counselName: string;
  counselReference: string;
}

export const approveOperatorStarterVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/starter-policies/:kind/approve",
  },
  async (req: ApproveWrite): Promise<OperatorStarterVersionWire> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      if (!Number.isInteger(req.version) || req.version < 1)
        throw coded.invalidArgument("invalid_input", "version is a whole number");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `starterApprove:${a.userID}:${req.kind}:${req.version}:${req.etag}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await tenancy.opsApproveStarterVersion({
            kind: req.kind,
            version: req.version,
            etag: req.etag,
            counselName: req.counselName,
            counselReference: req.counselReference,
            operatorId: a.userID,
          });
          const v = r.active;
          await logOperatorAction(
            a,
            null,
            "starter_policy.approved",
            `${req.kind} version ${v.version}: counsel ${v.counselName} (${v.counselReference})`,
            { key: `starter_policy.${req.kind}`, after: { version: v.version } },
          );
          return versionOf(
            v,
            await namesOf([v.draftedBy, ...(v.approvedBy ? [v.approvedBy] : [])]),
          );
        },
      );
    }),
);
