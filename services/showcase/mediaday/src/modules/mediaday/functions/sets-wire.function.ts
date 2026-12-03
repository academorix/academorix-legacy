import type {
  MediadayAiPortraitAnswer,
  MediadayKitCheck,
  MediadayLeftOutReason,
  MediadayLookStatus,
  MediadayPhotoAnswer,
  MediadayPose,
  MediadayProcessingRegion,
  MediadayReadiness,
  MediadayReferenceSource,
  MediadaySetStatus,
  MediadayStudioLook,
  PortraitStatus,
} from "@academorix/domain";

import type { LookVersionEntity } from "../../../database/entities/entities";

/*
 * Media day sets' wire types (ACA-867 slice 2). Every closed word is a written-out union from
 * @academorix/domain (Encore's parser refuses computed types); every shape here is an interface.
 * Public ids at the boundary, ISO instants. Never a reference photo's file id or a URL of a child's
 * photo; a kit photo (an object, never a person) is named by its file id so the screen can keep it.
 */

/** One kit photo of the look: an object, never a person. No URL in this slice. */
export interface KitPhotoWire {
  fileId: string | null;
  check: MediadayKitCheck | null;
}

export interface LookWire {
  version: number;
  status: MediadayLookStatus;
  studioLook: MediadayStudioLook;
  pose: MediadayPose;
  minimumAge: number;
  shirt: KitPhotoWire;
  crest: KitPhotoWire;
  tracksuit: KitPhotoWire;
  createdAt: string;
  createdByName: string | null;
}

export interface LookStateWire {
  /** The version in use; null before the first saved look. */
  inUse: LookWire | null;
  /** A newer version that is still checking or was refused (the screen says why). */
  pending: LookWire | null;
}

export interface MemberWire {
  athleteId: string;
  name: string;
  age: number | null;
  included: boolean;
  leftOutReason: MediadayLeftOutReason | null;
  photos: MediadayPhotoAnswer;
  aiPortrait: MediadayAiPortraitAnswer;
  askedAt: string | null;
  /** Who added the reference photo; never its file id or a URL. */
  referenceSource: MediadayReferenceSource | null;
  referenceAddedAt: string | null;
  /** Computed now, never stored. */
  readiness: MediadayReadiness;
  jobId: string | null;
  jobStatus: PortraitStatus | null;
  credits: number | null;
}

export interface SetCountsWire {
  ready: number;
  waiting: number;
  noPhoto: number;
  notIncluded: number;
}

export interface SetWire {
  id: string;
  teamId: string;
  teamName: string;
  status: MediadaySetStatus;
  lookVersion: number;
  studioLook: MediadayStudioLook;
  pose: MediadayPose;
  startedByName: string | null;
  startedAt: string | null;
  sentAt: string | null;
  finishedAt: string | null;
  /**
   * The day the set is planned to run (`YYYY-MM-DD`), or null. It sets how long the set holds its
   * members' reference photos (at most 60 days ahead; 60 days after creation without a date).
   */
  startsOn: string | null;
  version: number;
  members: MemberWire[];
  counts: SetCountsWire;
  /** AI credits the set's portraits were charged (a count, MD-8). */
  credits: number;
}

export interface SetRowWire {
  id: string;
  teamId: string;
  teamName: string;
  status: MediadaySetStatus;
  startedByName: string | null;
  startedAt: string | null;
  /** The day the set is planned to run (`YYYY-MM-DD`), or null. */
  startsOn: string | null;
  /** Members included. */
  inUse: number;
  /** Portraits made. */
  made: number;
  credits: number;
}

export interface ProcessingWire {
  region: MediadayProcessingRegion;
  acceptedAt: string | null;
  acceptedByName: string | null;
  textVersion: string | null;
}

export interface OverviewWire {
  enabled: boolean;
  processing: ProcessingWire;
  /** The minimum age of the look in use; null before one is saved. */
  minimumAge: number | null;
  sets: SetRowWire[];
  /** Only for `mediaday.manage`. */
  credits: { used: number } | null;
  canLook: boolean;
  canManage: boolean;
  canRun: boolean;
}

export interface SetPageWire {
  sets: SetRowWire[];
  nextCursor: string | null;
}

export interface AskFamiliesWire {
  asked: number;
  alreadyAsked: number;
}

export interface DownloadLinkWire {
  athleteId: string;
  url: string;
  expiresAt: string;
}

export interface DownloadWire {
  links: DownloadLinkWire[];
}

export interface ReferencePhotoWire {
  source: MediadayReferenceSource;
  addedAt: string;
}

const kit = (fileId: string | null, check: string | null): KitPhotoWire => ({
  fileId: fileId ?? null,
  check: (check as MediadayKitCheck | null) ?? null,
});

export const lookWire = (r: LookVersionEntity, createdByName: string | null): LookWire => ({
  version: r.version,
  status: r.status as MediadayLookStatus,
  studioLook: r.studioLook as MediadayStudioLook,
  pose: r.pose as MediadayPose,
  minimumAge: r.minAge,
  shirt: kit((r.shirtFileId as string | null) ?? null, r.shirtCheck ?? null),
  crest: kit((r.crestFileId as string | null) ?? null, r.crestCheck ?? null),
  tracksuit: kit((r.tracksuitFileId as string | null) ?? null, r.tracksuitCheck ?? null),
  createdAt: r.createdAt.toISOString(),
  createdByName,
});
