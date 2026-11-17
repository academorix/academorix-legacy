import type { AnchorJson, AttachmentJson } from "./entities";
import type { MentionablePerson } from "./notify";

/*
 * The wire types of activity: what its endpoints answer. They moved here from the endpoint files
 * (comments.ts, records.ts) when api.ts became generated; the fields are unchanged.
 */

export interface CommentWire {
  id: string;
  entityType: string;
  entityId: string;
  parentId: string | null;
  author: { userId: string; name: string };
  /** '' once deleted. Mentions are written `@[Name](usr_…)`. */
  body: string;
  mentions: MentionablePerson[];
  attachments: AttachmentJson[];
  /** Board comments: where the pin sits (board metres, optionally an element). */
  anchor: AnchorJson | null;
  reactions: { emoji: string; count: number; mine: boolean }[];
  pinnedAt: string | null;
  pinnedBy: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  editedAt: string | null;
  deleted: boolean;
  createdAt: string;
  canEdit: boolean;
  canDelete: boolean;
}

export interface ActivityPageWire {
  displayId: string;
  /** Pinned top-level comments (first page only), whatever their age. */
  pinned: CommentWire[];
  /** Top-level comments, newest first, each followed by nothing — replies are in `replies`. */
  comments: CommentWire[];
  /** Replies to the comments on this page (and to the pinned ones), oldest first. */
  replies: CommentWire[];
  nextCursor: string | null;
  canModerate: boolean;
}

export interface RecordRefWire {
  type: string;
  publicId: string;
  displayId: string;
}

export interface RecordQrWire {
  id: string;
  /** What the QR code encodes. Opaque: no record id, no personal data. */
  token: string;
  type: string;
  publicId: string;
  displayId: string;
  createdAt: string;
  createdByName: string;
}
