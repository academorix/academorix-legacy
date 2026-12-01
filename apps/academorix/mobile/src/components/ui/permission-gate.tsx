/*
 * Permission-gated screens that cannot get an answer (ACA-2933, incident W2). `usePermissionGate`
 * reads the tenancy context `useCan` answers from and says whether the screen may render, must keep
 * its role message, or must wait (components/ui/permission-gate-model.ts). `PermissionGateState`
 * draws the waiting states with the shared `QueryState`: its skeleton while the read runs, its
 * can't-reach state (offline / server failure, Try again) when it fails. No new words or design.
 */

import { useTenancyContext } from "@academorix/tenancy";
import { View } from "react-native";

import { QueryState } from "@/src/components/ui/screen";
import { useIsOnline } from "@/src/functions/connectivity.function";

import {
  gateQuery,
  permissionGateView,
  type GateQuery,
  type GateView,
} from "./permission-gate-model";

/** A gated screen's state and the permission read as a query for `QueryState`. */
export interface PermissionGate {
  view: GateView;
  query: GateQuery;
}

/**
 * `allowed` is the screen's `useCan(...)` answer (the permission part only, not a device policy).
 * Presentation only: the server still re-checks every request (AGENTS.md rule 5).
 */
export function usePermissionGate(allowed: boolean): PermissionGate {
  const { status, error, retry } = useTenancyContext();
  const online = useIsOnline();
  const read = { ready: status === "ready", error };
  return { view: permissionGateView(read, allowed, online), query: gateQuery(read, online, retry) };
}

/** The loading or can't-reach state in place of a gated screen; `title` names what did not load. */
export function PermissionGateState({ gate, title }: { gate: PermissionGate; title?: string }) {
  return (
    <View className="flex-1 bg-background" testID="permissionGate.state">
      <QueryState query={gate.query} {...(title !== undefined ? { title } : {})}>
        {() => null}
      </QueryState>
    </View>
  );
}
