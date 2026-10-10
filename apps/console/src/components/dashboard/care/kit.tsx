import {
  INJURY_STATUS_LABELS,
  REVIEW_STATE_LABELS,
  SIGNATURE_STATUS_LABELS,
  type DocumentReviewState,
  type FileDraft,
  type InjuryStatus,
  type MedicalClearance,
  type SignatureRequestStatus,
} from "@academorix/domain";
import { roleCan, type AcademorixPermission } from "@academorix/iam";
import {
  CircleCheck,
  CircleExclamation,
  Clock,
  FileText,
  ShieldCheck,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useCallback, useMemo, useRef, useState, type PointerEvent } from "react";

import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

/*
 * Shared bits for Messages, Documents & forms and Medical (agent-care): the permission hook
 * (iam over the console role — the server re-checks every call), status chips (soft, icon +
 * word; "success" renders in the brand's status teal), a local file slot, and the web
 * signature pad (SVG path capture, the same shape the app captures).
 */

export function useCareCan(permission: AcademorixPermission): boolean {
  const { me } = useConsoleSession();
  return roleCan(me?.consoleRole ?? null, permission);
}

type Tone = "default" | "accent" | "success" | "warning" | "danger";

function Pill({ tone, icon: I, label }: { tone: Tone; icon: typeof Clock; label: string }) {
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

const REVIEW: Record<DocumentReviewState, { tone: Tone; icon: typeof Clock }> = {
  pending: { tone: "default", icon: Clock },
  verified: { tone: "success", icon: CircleCheck },
  rejected: { tone: "warning", icon: TriangleExclamation },
};
export const ReviewPill = ({ state }: { state: DocumentReviewState }) => {
  const labels = useCareLabels();
  return <Pill {...REVIEW[state]} label={labels.reviewState(state)} />;
};

const SIGN: Record<SignatureRequestStatus, { tone: Tone; icon: typeof Clock }> = {
  pending: { tone: "accent", icon: Clock },
  signed: { tone: "success", icon: CircleCheck },
  declined: { tone: "danger", icon: CircleExclamation },
  expired: { tone: "warning", icon: TriangleExclamation },
  cancelled: { tone: "default", icon: FileText },
};
export const SignaturePill = ({ status }: { status: SignatureRequestStatus }) => {
  const labels = useCareLabels();
  return <Pill {...SIGN[status]} label={labels.signatureStatus(status)} />;
};

const INJURY: Record<InjuryStatus, { tone: Tone; icon: typeof Clock }> = {
  available: { tone: "success", icon: CircleCheck },
  injured: { tone: "danger", icon: CircleExclamation },
  cleared: { tone: "accent", icon: ShieldCheck },
};
export const InjuryPill = ({ status }: { status: InjuryStatus }) => {
  const labels = useCareLabels();
  return <Pill {...INJURY[status]} label={labels.injuryStatus(status)} />;
};

const CLEARANCE: Record<MedicalClearance, { tone: Tone; icon: typeof Clock }> = {
  valid: { tone: "success", icon: CircleCheck },
  expired: { tone: "danger", icon: CircleExclamation },
  unknown: { tone: "warning", icon: TriangleExclamation },
};
export const ClearancePill = ({ clearance }: { clearance: MedicalClearance }) => {
  const t = useT();
  const label = {
    valid: t("console.care.care.kit.clearanceValid"),
    expired: t("console.care.care.kit.clearanceExpired"),
    unknown: t("console.care.care.kit.clearanceUnknown"),
  }[clearance];
  return <Pill {...CLEARANCE[clearance]} label={label} />;
};

/** Review / signature / injury status words from the catalog (domain English as fallback). */
export function useCareLabels() {
  const t = useT();
  return useMemo(
    () => ({
      reviewState: (s: DocumentReviewState) =>
        t.dynamic(`console.care.care.kit.reviewState.${s}`, REVIEW_STATE_LABELS[s]),
      signatureStatus: (s: SignatureRequestStatus) =>
        t.dynamic(`console.care.care.kit.signatureStatus.${s}`, SIGNATURE_STATUS_LABELS[s]),
      injuryStatus: (s: InjuryStatus) =>
        t.dynamic(`console.care.care.kit.injuryStatus.${s}`, INJURY_STATUS_LABELS[s]),
    }),
    [t],
  );
}

/**
 * A picked file → a file slot. The file stays in the browser (object URL) until storage
 * exists; only name, type, size and the SHA-256 of the content reach the server.
 */
export async function fileToDraft(file: File): Promise<FileDraft> {
  let sha256: string | null = null;
  try {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    sha256 = null;
  }
  return {
    name: file.name,
    mime: file.type || "application/octet-stream",
    sizeBytes: file.size,
    sha256,
    url: URL.createObjectURL(file),
  };
}

/** Drawn signature (pointer events → SVG path in a 300×100 box). */
export function SignaturePad({ onChange }: { onChange: (path: string) => void }) {
  const t = useT();
  const [path, setPath] = useState("");
  const drawing = useRef(false);
  const ref = useRef<SVGSVGElement | null>(null);
  const point = useCallback((e: PointerEvent<SVGSVGElement>) => {
    const r = ref.current!.getBoundingClientRect();
    return `${(((e.clientX - r.left) / r.width) * 300).toFixed(1)} ${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}`;
  }, []);
  return (
    <div className="space-y-1">
      <svg
        ref={ref}
        aria-label={t("console.care.care.kit.signatureBox")}
        className="h-32 w-full touch-none rounded-md border border-border bg-surface"
        preserveAspectRatio="none"
        role="img"
        viewBox="0 0 300 100"
        onPointerDown={(e) => {
          drawing.current = true;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          setPath((p) => `${p} M${point(e)}`.trim());
        }}
        onPointerMove={(e) => {
          if (drawing.current) setPath((p) => `${p} L${point(e)}`);
        }}
        onPointerUp={() => {
          drawing.current = false;
          setPath((p) => {
            onChange(p);
            return p;
          });
        }}
      >
        <path
          d={path || "M0 0"}
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth={2.2}
        />
      </svg>
      <button
        className="type-small text-link"
        type="button"
        onClick={() => {
          setPath("");
          onChange("");
        }}
      >
        {t("console.care.care.kit.clearSignature")}
      </button>
    </div>
  );
}

export const formatWhen = (iso: string) =>
  new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
