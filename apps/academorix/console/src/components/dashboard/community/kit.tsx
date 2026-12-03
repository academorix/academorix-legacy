import type {
  CommunityAuthor,
  CommunityHome,
  CommunityModerationItem,
  CommunityPostView,
} from "@academorix/api";
import type { CommunityHoldReason } from "@academorix/domain";
import { Ellipsis } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { useScopeLabel, useScopeLevels } from "@academorix/tenancy";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { Link } from "react-router";

import type { ContextMenuAction } from "@/components/platform";
import { AttentionChip, LifecycleChip } from "@/components/platform";
import { moduleOn } from "@/functions/config.function";
import { useT } from "@/components/i18n/i18n";
import { useLiveModulesVersion } from "@/functions/remote-config.function";

import { RoleAvatar } from "../role-avatar";
import { spaceHref } from "./spaces-model";

/*
 * Shared pieces of the Community page (spec 055): the actions every tab reaches (rules gate, compose,
 * comments) through one context, the audience wording from the academy's own scope tree,
 * and small presentational parts. Everything a member may do comes from the server's `can*` flags.
 */

export type ComposerMode =
  /** `scopePath`: the space it starts on (a space's "Post to …"); the server checks it again. */
  | { type: "create"; kind?: "post" | "story"; scopePath?: string }
  | { type: "edit"; post: CommunityPostView }
  | { type: "share"; post: CommunityPostView };

export interface ReportTarget {
  targetType: "post" | "comment" | "live";
  targetId: string;
  /** What the analytics event names: a story is its own target there. */
  analyticsTarget: "post" | "story" | "comment" | "live";
  /**
   * A post or story with a photo or clip of its own, or a share of one: only then is "a child
   * without a photo yes" offered, as the server accepts it only there (ACA-3280).
   */
  hasPicture: boolean;
}

export interface ModerateTarget {
  targetType: "post" | "comment" | "live";
  targetId: string;
  /** The queue row, when the caller has one (it carries the reports). */
  item: CommunityModerationItem | null;
  /** Shown when there is no queue row and no post to fetch (a comment, a live title). */
  fallback?: { body: string; authorName: string };
}

export interface CommunityActions {
  home: CommunityHome;
  /** Runs `run` once the member has accepted the current rules (a dialog asks first). */
  guard: (run: () => void) => void;
  compose: (mode: ComposerMode) => void;
  comments: (post: CommunityPostView) => void;
  /** Opens the caller's own list of blocked members. */
  blocked: () => void;
}

const Ctx = createContext<CommunityActions | null>(null);
export const CommunityActionsProvider = Ctx.Provider;

export function useCommunity(): CommunityActions {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCommunity needs <CommunityActionsProvider>");
  return v;
}

/**
 * Whether the academy's `community` module is on (the Member Config's answer, live). Every hook
 * that follows the community stream takes it: while off, no socket is opened.
 */
export function useCommunityOn(): boolean {
  useLiveModulesVersion();
  return moduleOn("community");
}

/** Name and level word ("Team", "Branch") of an audience path, from the academy's scope tree. */
export function useAudienceInfo() {
  const { scopes } = useScopeLevels();
  const label = useScopeLabel();
  return useCallback(
    (path: string): { name: string; level: string } => {
      const node = scopes.find((s) => s.path === path);
      return node ? { name: node.name, level: label(node.type) } : { name: path, level: "" };
    },
    [scopes, label],
  );
}

/**
 * Every node of the academy at or under the paths the server says I may post (or go live) to,
 * in tree order: an owner holds the academy root and may post to any team under it; a coach
 * holds their team nodes. The server checks each choice again.
 */
export function useReachableAudiences(paths: readonly string[]): string[] {
  const { scopes } = useScopeLevels();
  return useMemo(() => {
    const within = (p: string) => paths.some((g) => p === g || p.startsWith(`${g}.`));
    const nodes = scopes
      .filter((s) => (s as { status?: string }).status !== "archived" && within(s.path))
      .map((s) => s.path)
      .sort((a, b) => a.localeCompare(b));
    // A path the tree doesn't know yet still shows (the server allowed it).
    for (const g of paths) if (!nodes.includes(g)) nodes.unshift(g);
    return nodes;
  }, [scopes, paths]);
}

export const authorRole = (a: CommunityAuthor) =>
  a.kind === "staff" ? "coach" : a.kind === "guardian" ? "guardian" : "athlete";

export function Author({ author, className }: { author: CommunityAuthor; className?: string }) {
  const t = useT();
  return (
    <span className={className ?? "flex min-w-0 items-center gap-2"}>
      <RoleAvatar
        className="size-10"
        name={author.name}
        role={authorRole(author)}
        seed={author.userId}
      />
      <span className="min-w-0">
        <span className="block truncate font-medium">
          <bdi>{author.name}</bdi>
        </span>
        <span className="type-small block text-muted">
          {t.dynamic(`console.community.author.${author.kind}`, author.kind)}
        </span>
      </span>
    </span>
  );
}

/** Where an item was posted: the node's name and its level word. */
export function AudienceLabel({ path, label }: { path: string; label: string }) {
  const info = useAudienceInfo();
  const level = info(path).level;
  return (
    <span>
      <bdi>{label}</bdi>
      {level ? <span className="text-muted"> · {level}</span> : null}
    </span>
  );
}

/** Where an item was posted, as a link to that space's page. */
export function SpaceLink({ path, label }: { path: string; label: string }) {
  return (
    <Link className="text-link" to={spaceHref(path)}>
      <AudienceLabel label={label} path={path} />
    </Link>
  );
}

/** A held item's chip; the reason is the chip's tooltip-free sentence beside it. */
export function HoldChip() {
  const t = useT();
  return <LifecycleChip label={t("console.community.hold.chip")} status="pending" />;
}

export function StateChip({ state }: { state: string }) {
  const t = useT();
  const label = t.dynamic(`console.community.state.${state}`, state);
  if (state === "held") return <LifecycleChip label={label} status="pending" />;
  if (state === "removed") return <LifecycleChip label={label} status="archived" />;
  return <LifecycleChip label={label} status="published" />;
}

export function EscalatedChip() {
  const t = useT();
  return (
    <AttentionChip label={t("console.community.moderation.priority")} status="action_required" />
  );
}

/** Why an item waits, in a sentence a member can read. */
export function useHoldText() {
  const t = useT();
  return (reason: CommunityHoldReason | null) =>
    t.dynamic(`console.community.hold.${reason ?? "generic"}`, t("console.community.hold.generic"));
}

/** The visible `•••` menu; the same actions open on right-click through `ContextMenu`. */
export function ActionsMenu({
  label,
  actions,
  onAction,
}: {
  label: string;
  actions: readonly ContextMenuAction[];
  onAction: (id: string) => void;
}) {
  if (actions.length === 0) return null;
  return (
    <Dropdown>
      <Button isIconOnly aria-label={label} size="sm" variant="ghost">
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
        <Dropdown.Menu aria-label={label} onAction={(k) => onAction(String(k))}>
          {actions.map((a) => (
            <Dropdown.Item
              key={a.id}
              id={a.id}
              textValue={a.label}
              variant={a.tone === "danger" ? "danger" : undefined}
            >
              {a.icon ? <span className="flex size-4 shrink-0 items-center">{a.icon}</span> : null}
              <Label>{a.label}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** The moderation contact line, or the fallback when the academy has not set one. */
export function ContactLine({ contact, children }: { contact: string; children?: ReactNode }) {
  const t = useT();
  return (
    <p className="type-small text-muted">
      {contact.trim()
        ? t("console.community.contact.line", { who: contact })
        : t("console.community.contact.fallback")}
      {children}
    </p>
  );
}
