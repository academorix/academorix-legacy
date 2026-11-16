import type {
  AddConnectionInput,
  CustomConnection,
  CustomConnectionMode,
  CustomConnectionsApi,
  CustomConnectionsView,
} from "../contracts/customconnections";
import { ApiError } from "../core/errors";
import { refuseAPerson } from "./academy-notes";
import { adminOf, recordAudit, type StoredCustomConnection } from "./admin-state";
import { LOCAL_NOW, LOCAL_TODAY } from "./base";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * ADD A CONNECTION on sample data (board CcConnections): another system the authority asks to
 * connect. Adding is asking: nothing is called, the other system has not answered, and the card
 * says "Not connected" and the day it was asked. The demo keeps each one in the admin state
 * ("Reset demo data" clears them) and writes a line of the audit log.
 */

const MODES: readonly CustomConnectionMode[] = ["check", "counts", "file"];
const OPTIONS = { modes: MODES, nameMax: 60, purposeMax: 140, maxConnections: 6 } as const;

const invalid = (details: { field: string; message: string }[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);
const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);

const view = ({ world }: Caller, stored: StoredCustomConnection): CustomConnection => ({
  id: stored.id,
  name: stored.name,
  purpose: stored.purpose,
  mode: stored.mode,
  status: "not_connected",
  askedOn: stored.at.slice(0, 10) || LOCAL_TODAY,
  addedBy: world.officialRef(stored.by),
  addedAt: world.at(stored.at),
});

export function customConnectionsFixture(rt: FixtureRuntime): CustomConnectionsApi {
  const reader = (): Caller => {
    const caller = rt.caller("settings");
    if (!caller.official.can.manageSettings)
      throw new ApiError("permission_denied", "Your role cannot open connections.");
    return caller;
  };
  return {
    listCustomConnections: () =>
      rt.read("listCustomConnections", (): CustomConnectionsView => {
        const caller = reader();
        return {
          connections: [...adminOf(rt).customConnections].reverse().map((c) => view(caller, c)),
          options: OPTIONS,
          can: { add: caller.official.can.manageSettings },
        };
      }),

    addConnection: ({ idempotencyKey, ...input }: AddConnectionInput) =>
      rt.write("addConnection", idempotencyKey, () => {
        const caller = reader();
        const admin = adminOf(rt);
        const name = String(input.name ?? "")
          .trim()
          .replace(/\s+/g, " ");
        const purpose = String(input.purpose ?? "")
          .trim()
          .replace(/\s+/g, " ");
        const details: { field: string; message: string }[] = [];
        refuseAPerson("name", name);
        refuseAPerson("purpose", purpose);
        if (name.length < 3) details.push({ field: "name", message: "Name the other system." });
        if (name.length > OPTIONS.nameMax)
          details.push({ field: "name", message: "Use 60 characters at most." });
        if (purpose.length < 3)
          details.push({ field: "purpose", message: "Say what it checks or what is sent." });
        if (purpose.length > OPTIONS.purposeMax)
          details.push({ field: "purpose", message: "Use 140 characters at most." });
        if (!MODES.includes(input.mode))
          details.push({ field: "mode", message: "Choose how the system takes part." });
        if (details.length) throw invalid(details);
        if (admin.customConnections.length >= OPTIONS.maxConnections)
          throw refused("The authority cannot add more connections.", "too_many");
        if (admin.customConnections.some((c) => c.name.toLowerCase() === name.toLowerCase()))
          throw refused("A connection with this name already exists.", "already_added");
        const stored: StoredCustomConnection = {
          id: `con_demo_${admin.customConnections.length + 1}`,
          name,
          purpose,
          mode: input.mode,
          by: caller.official.key,
          at: LOCAL_NOW,
        };
        admin.customConnections.push(stored);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "added_connection", params: { name } },
          academy: "all",
        });
        return view(caller, stored);
      }),
  };
}
