import type { ActionAiDeclaration, ModuleKey } from "@academorix/api";
import type { ActionRisk, AddOnId } from "@academorix/domain";

import type { ExportRef } from "./declaration";

/*
 * What an action or a query says about itself beyond the HTTP shape (platform foundations F13,
 * F18, F20; ADR 0050, 0053, 0054). It sits on a declaration as `meta` (services/platform/service-kit/kit/
 * declaration.ts) and is LITERALS ONLY, like the rest of `service.declaration.ts`: the generator
 * (packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs) and the catalogue (packages/academorix/cli/src/core/scripts/api/action-catalogue.script.mjs) read it
 * as text and never run it.
 *
 * The generated wrapper acts on four fields: `module` first, right after the session is read
 * (the service's module gate, platform/service-kit/module-gate.ts, ACA-2583), then in this order after the
 * permission check `app` (assertApp, platform/service-kit/app-gate.ts), `input` (validateInput, platform/service-kit/kit/validate-input.ts), and
 * after the commit `live` (one record-changed notice per `ActionResult.live` entry). The other
 * fields feed the catalogue (apps/academorix/docs/src/internal/api/actions.json) and, through it, the AI tool table, which
 * stays switched off (flag `ai.tools.generated`).
 *
 * Field names follow Stackra's where they mean the same thing (`risk`, `actors`, `tool`).
 */

/** Who may call it. "user" is a signed-in member; "agent" only through the Assistant's server path. */
export type ActionActor =
  | "user"
  | "agent"
  | "service"
  | "system"
  | "job"
  | "anonymous"
  | "operator";

/**
 * What an action does besides its write, in Stackra's closed set of effect tags (ADR 0099 there):
 * money moves, security changes, personal data, reaching people outside the academy, a change that
 * can't be undone, many records at once. The MCP manifest (packages/academorix/cli/src/core/scripts/deploy/mcp-manifest.mjs) joins
 * them to the tags it derives, refuses any other word, and derives the tool's hints from them.
 */
export type ActionEffect =
  | "financial"
  | "security"
  | "pii"
  | "external_communication"
  | "irreversible"
  | "bulk";

export interface ActionToolMeta {
  /** The tool's name as the model sees it: lower snake, unique across the catalogue. */
  name: string;
  /** Always false here: a tool is switched on by the owner per row, never by a declaration. */
  default: false;
  /** What the tool does, for the model, in one sentence. */
  description?: string;
  /** The response fields the tool may return (the allow-list); none of them special or secret. */
  fields?: readonly string[];
}

export interface ActionMeta {
  /**
   * The row's risk level, L0 to L4 (`RISK_MEANING` in @academorix/domain). It wins over the level the
   * catalogue reads from the permission (packages/academorix/iam/src/core/permissions/permission-risk.ts) and is the
   * only way to give one to an endpoint whose permission is "member" or has no level. A row with
   * neither counts as L4 (`riskSource: "unknown"` in apps/academorix/docs/src/internal/api/actions.json), so it is never a tool
   * (ACA-2720).
   */
  risk: ActionRisk;
  actors?: readonly ActionActor[];
  /** The ADR 0053 app key (an add-on id) the academy must have, or null for the core. */
  app?: AddOnId | null;
  /**
   * The module of MODULE_FLAGS the endpoint belongs to: while it is off for the caller's academy the
   * wrapper refuses with `module_off` (`gate.requireModule`, from the service's `./gate.ts`).
   */
  module?: ModuleKey;
  /** The request's zod schema: an export of the service folder (re-exported from @academorix/forms). */
  input?: ExportRef;
  /** Hooks: the resource this action lists or changes, and the resources a write invalidates. */
  resource?: string;
  invalidates?: readonly string[];
  /** A write announces each changed record to live tables after it commits (ActionResult.live). */
  live?: boolean;
  /**
   * The resource word of the live notice when it differs from `resource` (the hooks' word): facilities'
   * updateFacility announces "facility" while its hooks resource is "facilities". Defaults to `resource`.
   */
  liveResource?: string;
  /** It reads or writes special-category data: never an AI tool, audited on read. */
  sensitive?: boolean;
  /** Its effect tags; the MCP manifest adds the ones it can derive (`irreversible` makes a tool destructive). */
  effects?: readonly ActionEffect[];
  tool?: ActionToolMeta;
  /**
   * Listed in the public API (ACA-2743): `pnpm academorix gen openapi`
   * (packages/academorix/cli/src/core/scripts/deploy/openapi.mjs) writes an OpenAPI 3.1 operation
   * for it into apps/academorix/docs/src/content/api/openapi.public.generated.json, which the Help Centre
   * serves at /openapi.json, and `pnpm academorix api compat` then refuses its removal or a change
   * of its method, path or authentication. The generator refuses the mark on an internal, operator
   * or sensitive endpoint, a special-category service, a never-line of the safety lines, an L4 or
   * unread risk, or an argument that names an academy or a scope. It writes nothing into the
   * generated wrapper.
   */
  public?: true;
  /**
   * The AI declaration of ADR 0084 section 4.1 (`ActionMeta.tool` grown into `meta.ai`): the
   * assistant registry is generated from it by `academorix gen contributions`. Literals only;
   * `default` is always false, and gen refuses a block the never-tool lists refuse.
   */
  ai?: ActionAiDeclaration;
}
