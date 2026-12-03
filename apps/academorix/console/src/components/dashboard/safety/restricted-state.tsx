import { Lock, ShieldExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/components/i18n/i18n";
import { StatePage } from "@/components/platform/state-page";

import { ToneChip } from "../tone-chip";
import { RaiseConcernDrawer } from "./raise-concern-drawer";
import { useShowRaiseConcern } from "./use-raise-concern";

/*
 * The one restricted state for safeguarding (ACA-3192, board SafetyMapP1 "Four ways a screen says
 * not for you", way 1): the case queue, a case drawer and the route gate's no-access page all draw
 * this, so a person off the DSL rota reads one wording everywhere. A Restricted chip (lock and word,
 * never colour alone), who can open the case log, and Raise a concern when the server lets the
 * caller raise one (`useShowRaiseConcern`, the caller's own grant). It never says whether a case
 * exists: no count, no empty table, no greyed rows.
 */
export function SafeguardingRestricted({ testId }: { testId?: string }) {
  const t = useT();
  const mayRaise = useShowRaiseConcern();
  const [raising, setRaising] = useState(false);
  return (
    <>
      <StatePage
        actions={
          mayRaise ? (
            <Button className="min-h-11 sm:min-h-9" size="sm" onPress={() => setRaising(true)}>
              <ShieldExclamation aria-hidden className="size-4" />
              {t("console.care.safety.raiseConcern.title")}
            </Button>
          ) : null
        }
        body={t("console.care.safetyMap.restricted.body")}
        illustration="primer-biometric"
        role="status"
        testId={testId ?? "safeguarding-restricted"}
        title={
          <ToneChip icon={Lock} label={t("console.care.safety.kit.restricted")} tone="warning" />
        }
      />
      {mayRaise ? <RaiseConcernDrawer isOpen={raising} onOpenChange={setRaising} /> : null}
    </>
  );
}
