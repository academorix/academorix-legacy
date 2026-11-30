/*
 * Spec 058 E.23 / E.25 — what the wallet says while its session units and waiting extras have not
 * loaded, or could not. The units and extras sections draw nothing for an academy that sells no
 * session units, so without this a failed read looked like "none". Here a read in flight says
 * "Checking" and a failed (or offline) one says "Couldn't check" with a retry; a read that
 * answered (even with nothing) adds no line, and a switched-off module adds none either.
 * Presentation only: the server's answer is never recomputed.
 */
import { isNotAvailable } from "@academorix/api";
import { useMyEntitlements, useMyExtras } from "@academorix/api/react";
import { LinkButton } from "heroui-native";
import { View } from "react-native";

import { Notice } from "@/src/components/ui/notice";
import { useI18n } from "@/src/components/i18n/i18n";

import { loadNoteState } from "./load-note-state";

type Read = ReturnType<typeof useMyEntitlements> | ReturnType<typeof useMyExtras>;

const noteFor = (q: Read) =>
  loadNoteState({
    isPending: q.isPending,
    isError: q.isError,
    data: q.data,
    fetchStatus: q.fetchStatus,
    notAvailable: q.isError && isNotAvailable(q.error),
  });

export function WalletLoadNotes() {
  const { t } = useI18n();
  const units = useMyEntitlements();
  const extras = useMyExtras();
  const unitsState = noteFor(units);
  const extrasState = noteFor(extras);
  // Waiting extras say nothing while they load: only a failed read is worth a line.
  if (!unitsState && extrasState !== "failed") return null;
  const retry = (testID: string, read: Read) => (
    <LinkButton
      size="sm"
      testID={testID}
      accessibilityLabel={t("mobile.queryState.retry")}
      onPress={() => void read.refetch()}
      className="h-auto min-h-11 px-0"
    >
      <LinkButton.Label className="font-body-semibold text-sm text-link">
        {t("mobile.queryState.retry")}
      </LinkButton.Label>
    </LinkButton>
  );
  return (
    <View className="gap-3">
      {unitsState === "checking" ? (
        <Notice testID="wallet.units.checking" tone="info" compact role="status">
          {t("mobile.wallet.units.checking")}
        </Notice>
      ) : null}
      {unitsState === "failed" ? (
        <Notice
          testID="wallet.units.failed"
          tone="warning"
          compact
          role="status"
          action={retry("wallet.units.retry", units)}
        >
          {t("mobile.wallet.units.failed")}
        </Notice>
      ) : null}
      {extrasState === "failed" ? (
        <Notice
          testID="wallet.extras.failed"
          tone="warning"
          compact
          role="status"
          action={retry("wallet.extras.retry", extras)}
        >
          {t("mobile.wallet.extras.failed")}
        </Notice>
      ) : null}
    </View>
  );
}
