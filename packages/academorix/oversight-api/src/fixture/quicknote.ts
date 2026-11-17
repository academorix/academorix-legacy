import type { QuickNote, QuickNoteApi, QuickNotes, QuickNoteTarget } from "../contracts/quicknote";
import { ApiError } from "../core/errors";
import { refuseAPerson } from "./academy-notes";
import { LOCAL_NOW, LOCAL_TODAY } from "./base";
import { PERSON_IN_PHOTO } from "./field-data";
import { attachFiles, claimFile, officialUploader } from "./files";
import { device } from "./field";
import { allInspections, type InspectionRecord } from "./inspections-data";
import { notesOf, type StoredQuickNote } from "./quicknote-data";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";

/*
 * The inspector's quick note, on sample data (design canvas, board CcInspectorPhone): a few words
 * and one photo of a place put on the record of one of the caller's own visits. The demo keeps
 * each note in `FixtureState.quickNotes`; "Reset demo data" clears them. A note typed while the
 * device is offline is kept on it (`pending`) and goes when the device is online again.
 */

const NOW_TIME = LOCAL_NOW.slice(11, 16);
const TEXT_MAX = 500;
/** How many visits after today a note can still go on (the app's "Next"). */
const NEXT_VISITS = 2;

function invalid(field: string, message: string): never {
  throw new ApiError("invalid_argument", message, [{ field, message }]);
}

/** The visits of the caller a note can go on: today's by time, then the next ones. */
function visitsOf(caller: Caller, state: FixtureState): InspectionRecord[] {
  const mine = allInspections(state).filter(
    (i) => i.inspector === caller.official.key && i.status !== "cancelled",
  );
  const byDay = (a: InspectionRecord, b: InspectionRecord) =>
    a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
  return [
    ...mine.filter((i) => i.date === LOCAL_TODAY).sort(byDay),
    ...mine
      .filter((i) => i.date > LOCAL_TODAY)
      .sort(byDay)
      .slice(0, NEXT_VISITS),
  ];
}

export function quickNoteFixture(rt: FixtureRuntime): QuickNoteApi {
  const inspector = () => {
    const caller = rt.caller("inspections");
    if (!caller.official.can.conductInspections)
      throw new ApiError("permission_denied", "Your role does not carry out visits.");
    return caller;
  };
  const view = (caller: Caller, n: StoredQuickNote): QuickNote => {
    const visit = allInspections(rt.state).find((i) => i.id === n.inspectionId)!;
    return {
      id: n.id,
      inspectionId: n.inspectionId,
      academy: caller.world.academyRef(visit.academy),
      text: n.text,
      photo: n.photo,
      ...(n.photoFileId ? { photoFileId: n.photoFileId } : {}),
      date: n.date,
      savedAt: n.savedAt,
      pending: Boolean(n.pending),
    };
  };

  return {
    getQuickNotes: () =>
      rt.read("getQuickNotes", (): QuickNotes => {
        const caller = inspector();
        const targets = visitsOf(caller, rt.state).map((i): QuickNoteTarget => ({
          inspectionId: i.id,
          academy: caller.world.academyRef(i.academy),
          kind: i.kind,
          date: i.date,
          time: i.time,
          today: i.date === LOCAL_TODAY,
          onSite: i.status === "on_site",
        }));
        return {
          targets,
          notes: notesOf(rt.state, caller.official.key)
            .sort((a, b) => b.seq - a.seq)
            .map((n) => view(caller, n)),
          device: device(caller, rt),
        };
      }),

    saveQuickNote: (input) =>
      rt.write("saveQuickNote", input.idempotencyKey, () => {
        const caller = inspector();
        const visit = visitsOf(caller, rt.state).find((i) => i.id === input.inspectionId);
        // A visit that is not the caller's own, or not coming up, is the same as one that does not exist.
        if (!visit) throw new ApiError("not_found", "Not found.");
        if (typeof input.text !== "string") invalid("text", "Text is expected.");
        const text = input.text.trim();
        if (!text) invalid("text", "Write the note.");
        if (text.length > TEXT_MAX) invalid("text", `At most ${TEXT_MAX} characters.`);
        refuseAPerson("text", text);
        let photo: string | undefined;
        let photoFileId: string | undefined;
        if (input.photoFileId !== undefined) {
          if (input.photo !== undefined)
            invalid("photo", "Send the photo as a file or a name, not both.");
          const f = claimFile(
            rt,
            input.photoFileId,
            officialUploader(caller),
            ["quick_note_photo"],
            "photoFileId",
          );
          photo = f.name;
          photoFileId = f.id;
        } else if (input.photo !== undefined) {
          if (typeof input.photo !== "string") invalid("photo", "A file name is expected.");
          photo = input.photo.trim();
          if (!photo || photo.length > 120)
            invalid("photo", "A file name of at most 120 characters.");
          if (PERSON_IN_PHOTO.test(photo)) invalid("photo", "A photo may show no person.");
        }
        const mine = (rt.state.quickNotes[visit.id] ??= []);
        const stored: StoredQuickNote = {
          id: `qn_${visit.id}_${mine.length + 1}`,
          inspectionId: visit.id,
          by: caller.official.key,
          text,
          photo,
          ...(photoFileId ? { photoFileId } : {}),
          date: LOCAL_TODAY,
          savedAt: NOW_TIME,
          seq: Object.values(rt.state.quickNotes).flat().length + 1,
          pending: rt.state.fieldOffline[caller.official.id] ? true : undefined,
        };
        mine.push(stored);
        if (photoFileId) attachFiles(rt, `quicknote:${stored.id}`, [photoFileId]);
        return view(caller, stored);
      }),
  };
}
