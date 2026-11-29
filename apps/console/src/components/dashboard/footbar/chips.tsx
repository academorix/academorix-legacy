import type { EptsStatus } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { ConnectionStatus, SuggestionStatus } from "@academorix/domain";
import {
  CircleCheck,
  CircleInfo,
  CircleXmark,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";

/*
 * Footbar status chips — soft, icon + word, so state is never carried by colour alone.
 * Status is teal (`success` resolves to the brand teal); warning/danger always carry an icon.
 */

type Tone = "default" | "accent" | "success" | "warning" | "danger";
type Icon = typeof CircleInfo;
type Key = AcademorixMessageKey;

function StatusChip({ tone, icon: I, label }: { tone: Tone; icon: Icon; label: Key }) {
  const t = useT();
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{t(label)}</Chip.Label>
    </Chip>
  );
}

const CONNECTION: Record<ConnectionStatus, { tone: Tone; icon: Icon; label: Key }> = {
  connected: {
    tone: "success",
    icon: CircleCheck,
    label: "console.development.footbar.status.connected",
  },
  needs_reconnect: {
    tone: "warning",
    icon: TriangleExclamation,
    label: "console.development.footbar.status.needsReconnect",
  },
  revoked: {
    tone: "default",
    icon: CircleXmark,
    label: "console.development.footbar.status.disconnected",
  },
};

/** The connection status word, translated. */
export function useConnectionLabel() {
  const t = useT();
  return (s: ConnectionStatus | null) =>
    t(s ? CONNECTION[s].label : "console.development.footbar.status.notConnected");
}

export function ConnectionChip({ status }: { status: ConnectionStatus | null }) {
  if (!status)
    return (
      <StatusChip
        icon={CircleInfo}
        label="console.development.footbar.status.notConnected"
        tone="default"
      />
    );
  return <StatusChip {...CONNECTION[status]} />;
}

const SUGGESTION: Record<SuggestionStatus, { tone: Tone; icon: Icon; label: Key }> = {
  pending: {
    tone: "default",
    icon: Clock,
    label: "console.development.footbar.suggestion.pending",
  },
  approved: {
    tone: "success",
    icon: CircleCheck,
    label: "console.development.footbar.suggestion.approved",
  },
  rejected: {
    tone: "default",
    icon: CircleXmark,
    label: "console.development.footbar.suggestion.rejected",
  },
};

export function SuggestionChip({ status }: { status: SuggestionStatus }) {
  return <StatusChip {...SUGGESTION[status]} />;
}

export function EptsChip({ status }: { status: EptsStatus }) {
  if (status === "none") return null;
  return status === "ready" ? (
    <StatusChip
      icon={CircleCheck}
      label="console.development.footbar.epts.timelineReady"
      tone="success"
    />
  ) : (
    <StatusChip
      icon={Clock}
      label="console.development.footbar.epts.timelinePreparing"
      tone="default"
    />
  );
}
