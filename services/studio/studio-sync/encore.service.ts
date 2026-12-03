import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  suspendedGuard,
} from "#lib/read-only";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("studio-sync");

/**
 * studio-sync — Live Boards (spec 047 Phase 2): Coach Studio boards edited together as a Yjs
 * document over `/studio/sync/:boardId` (`streamInOut`), with remote cursors. Studio owns the
 * board and its persisted document (`studio.board_documents`, RLS); this service holds the
 * live copy per instance, fans updates out through `studio-sync-fanout`, and persists through
 * studio's internal endpoints. Online-only document collaboration — not an offline sync engine.
 */
export default new Service("studio-sync", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    humanOnly,
    suspendedGuard,
  ],
});
