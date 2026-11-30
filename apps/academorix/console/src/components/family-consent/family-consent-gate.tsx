import { useFamilyConsentStatus } from "@academorix/api/react";
import { Spinner } from "@heroui/react";
import { lazy, Suspense, useState, type ReactNode } from "react";

import { useConsoleSession } from "@/components/console-session/console-session";

import { consoleFamilyConsentGate } from "./family-consent-model";

/*
 * The console's first-use family consent gate (owner decision of 27 Nov 2026). It holds the
 * console behind the consent step while the server says this member, as a parent or guardian
 * here, must answer (`blocking`): on first use, and again when the consent version changes.
 * Members with no child here (most staff) never see the step, and a failed read never locks
 * anyone out (the server still keeps the gated features off). The step itself is its own chunk:
 * only a guardian who has to answer downloads it.
 */

const FamilyConsentStep = lazy(() =>
  import("./family-consent-step").then((m) => ({ default: m.FamilyConsentStep })),
);

/** One tab: the read-only note is shown once, then the console opens (the features stay off). */
let readOnlySeenInTab = false;

function Waiting() {
  return (
    <div className="grid min-h-dvh place-items-center bg-background">
      <Spinner aria-hidden size="lg" />
    </div>
  );
}

export function FamilyConsentGate({ children }: { children: ReactNode }) {
  const { status: session } = useConsoleSession();
  const status = useFamilyConsentStatus(session === "ready");
  const [readOnlySeen, setReadOnlySeen] = useState(readOnlySeenInTab);
  const gate = consoleFamilyConsentGate(status, readOnlySeen);
  if (gate === "wait") return <Waiting />;
  if (gate === "console" || !status.data) return children;
  return (
    <Suspense fallback={<Waiting />}>
      <FamilyConsentStep
        status={status.data}
        onContinue={() => {
          readOnlySeenInTab = true;
          setReadOnlySeen(true);
        }}
      />
    </Suspense>
  );
}
