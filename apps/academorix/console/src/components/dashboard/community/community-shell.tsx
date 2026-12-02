import type { CommunityHome, CommunityPostView } from "@academorix/api";
import { useAcceptCommunityRules } from "@academorix/api/react";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";

import { errorSentence, notify } from "@/components/platform";
import { useT, useTn } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { BlockedSheet } from "./blocked";
import { CommentsPanel } from "./comments";
import { ComposerSheet } from "./composer";
import {
  AudienceLabel,
  CommunityActionsProvider,
  ContactLine,
  type CommunityActions,
  type ComposerMode,
} from "./kit";

/*
 * What every Community page shares (the home and a space's page, ACA-881): the rules gate before a
 * first post or comment, the composer, the comments sheet and the blocked members sheet, reached
 * through one context. The server decides every answer; this only opens the right overlay.
 */
export function CommunityShell({ home, children }: { home: CommunityHome; children: ReactNode }) {
  const t = useT();
  const tn = useTn();
  const accept = useAcceptCommunityRules();
  const [composer, setComposer] = useState<ComposerMode | null>(null);
  const [commenting, setCommenting] = useState<CommunityPostView | null>(null);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);

  // The rules come before the first post or comment: ask, then carry on with what was asked.
  const guard = useCallback(
    (run: () => void) => {
      if (home.rulesAccepted) {
        run();
        return;
      }
      pending.current = run;
      setRulesOpen(true);
    },
    [home.rulesAccepted],
  );

  const actions = useMemo<CommunityActions>(
    () => ({
      home,
      guard,
      compose: setComposer,
      comments: setCommenting,
      blocked: () => setBlockedOpen(true),
    }),
    [home, guard],
  );

  return (
    <CommunityActionsProvider value={actions}>
      {children}
      <ComposerSheet mode={composer} onClose={() => setComposer(null)} />
      <BlockedSheet isOpen={blockedOpen} onClose={() => setBlockedOpen(false)} />
      <OverlaySheet
        ariaLabel={t("console.community.comments.title")}
        isOpen={commenting !== null}
        size="md"
        onOpenChange={(o) => !o && setCommenting(null)}
      >
        {commenting ? (
          <ResourceDrawer
            hideCancel
            subtitle={
              <span>
                <bdi>{commenting.author.name}</bdi> ·{" "}
                <AudienceLabel
                  label={commenting.audience.label}
                  path={commenting.audience.scopePath}
                />
              </span>
            }
            title={t("console.community.comments.title")}
          >
            <DrawerSection title={t("console.community.comments.title")}>
              <CommentsPanel
                blockedText={commenting.commentBlocked}
                canComment={commenting.canComment}
                target={{ targetType: "post", targetId: commenting.id }}
              />
            </DrawerSection>
          </ResourceDrawer>
        ) : null}
      </OverlaySheet>
      <ConfirmDialog
        isOpen={rulesOpen}
        spec={{
          title: tn("console.community.rules.title"),
          body: (
            <div className="space-y-3">
              <p>{tn("console.community.rules.intro")}</p>
              <ul className="list-disc space-y-1 ps-5">
                <li>{tn("console.community.rules.kind")}</li>
                <li>{tn("console.community.rules.consent")}</li>
                <li>{tn("console.community.rules.noPrivate")}</li>
                <li>{tn("console.community.rules.report")}</li>
                <li>{tn("console.community.rules.moderators")}</li>
              </ul>
              <ContactLine contact={home.moderationContact} />
            </div>
          ),
          confirmLabel: tn("console.community.rules.accept"),
          tone: "default",
        }}
        onConfirm={async () => {
          try {
            await accept.mutateAsync({ version: home.rulesVersion });
          } catch (e) {
            pending.current = null;
            notify.danger(errorSentence(e));
            return;
          }
          const run = pending.current;
          pending.current = null;
          run?.();
        }}
        onOpenChange={(o) => {
          setRulesOpen(o);
          // Closing without accepting drops what was asked; an accepted one already ran.
          if (!o) pending.current = null;
        }}
      />
    </CommunityActionsProvider>
  );
}
