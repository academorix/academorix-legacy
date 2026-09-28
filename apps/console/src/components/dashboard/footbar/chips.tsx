import type { EptsStatus } from "@academorix/api";
import type { ConnectionStatus, SuggestionStatus } from "@academorix/domain";
import {
  CircleCheck,
  CircleInfo,
  CircleXmark,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

/*
 * Footbar status chips — soft, icon + word, so state is never carried by colour alone.
 * Status is teal (`success` resolves to the brand teal); warning/danger always carry an icon.
 */

type Tone = "default" | "accent" | "success" | "warning" | "danger";
type Icon = typeof CircleInfo;

function StatusChip({ tone, icon: I, label }: { tone: Tone; icon: Icon; label: string }) {
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

const CONNECTION: Record<ConnectionStatus, { tone: Tone; icon: Icon; label: string }> = {
  connected: { tone: "success", icon: CircleCheck, label: "Connected" },
  needs_reconnect: { tone: "warning", icon: TriangleExclamation, label: "Reconnect needed" },
  revoked: { tone: "default", icon: CircleXmark, label: "Disconnected" },
};

export const CONNECTION_LABEL = (s: ConnectionStatus | null) =>
  s ? CONNECTION[s].label : "Not connected";

export function ConnectionChip({ status }: { status: ConnectionStatus | null }) {
  if (!status) return <StatusChip icon={CircleInfo} label="Not connected" tone="default" />;
  return <StatusChip {...CONNECTION[status]} />;
}

const SUGGESTION: Record<SuggestionStatus, { tone: Tone; icon: Icon; label: string }> = {
  pending: { tone: "default", icon: Clock, label: "Pending review" },
  approved: { tone: "success", icon: CircleCheck, label: "Approved" },
  rejected: { tone: "default", icon: CircleXmark, label: "Rejected" },
};

export function SuggestionChip({ status }: { status: SuggestionStatus }) {
  return <StatusChip {...SUGGESTION[status]} />;
}

export function EptsChip({ status }: { status: EptsStatus }) {
  if (status === "none") return null;
  return status === "ready" ? (
    <StatusChip icon={CircleCheck} label="Timeline ready" tone="success" />
  ) : (
    <StatusChip icon={Clock} label="Timeline preparing" tone="default" />
  );
}
