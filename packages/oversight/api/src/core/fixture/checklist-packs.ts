import type {
  ChecklistModule,
  ChecklistPack,
  ChecklistPackItem,
  ChecklistPackSummary,
  EvidenceRule,
  ItemAnswerType,
  PackModuleSlot,
} from "../../contracts/checklist-packs";
import type { FindingSeverity, LocalizedText, SportKey } from "../../contracts/common";
import type { AcademyFacts, ItemCondition, VisitKind } from "../../contracts/visit-kinds";
import { VISIT_KIND_RULES } from "../../contracts/visit-kinds";
import { contentHashOf, type ModuleLookup } from "../checklist";
import { PACK, standardOf } from "./academies-data";
import { FOLLOW_UP_SAMPLE, PACK_ITEMS, SEVERITY_RULES } from "./field-data";

/*
 * CHECKLIST PACKS on sample data: the platform forms engine's checklist kind, simulated with the shapes
 * the contract proposes (`contracts/checklist-packs.ts`), so the swap to the real engine is the adapter's.
 * Nothing here imports the forms package and nothing here designs the engine: a module is items written
 * once, a pack lists the modules it takes and the condition of each, and a visit pins the assembled
 * snapshot (`@academorix/oversight-api/checklist`).
 *
 * - `core` is the sample pack's 32 items (version 3 of the pack, in force from `PACK.inForceFrom`; version
 *   2 had two items fewer and a lower severity on the ratio item, so a diff and a pinned old visit exist).
 * - Modules by sport (`sport:*`), by facility (`facility:pool`, `facility:gym`, `facility:transport`) and by
 *   kind of visit (`kind:*`) carry the items the others do not. A follow-up takes the 13 sampled items of
 *   `kind:follow_up` plus the academy's open findings (`visitItems`).
 * - The wording of a core item is the app's catalogue (`textKey`); every other item has its wording here,
 *   in English and Arabic, because it is data of the authority, not of the app.
 * - Only adults and equipment are counted or sampled; nothing about a child is an item.
 */

export type { ChecklistModule, ChecklistPack, ChecklistPackItem, ChecklistPackSummary };

const t = (en: string, ar: string): LocalizedText => ({ en, ar });

const REPLY: Record<FindingSeverity, { replyDays?: number; replyHours?: number }> = {
  critical: { replyHours: SEVERITY_RULES[0].replyHours },
  major: { replyDays: SEVERITY_RULES[1].replyDays },
  minor: { replyDays: SEVERITY_RULES[2].replyDays },
};

const NO_EVIDENCE: EvidenceRule = { when: "never", types: ["photo"], max: 3 };
const PHOTO_WHEN_NOT_MET: EvidenceRule = { when: "when_not_met", types: ["photo"], max: 3 };

type Overrides = Partial<
  Pick<
    ChecklistPackItem,
    | "options"
    | "notMetWhen"
    | "range"
    | "pastDateIsNotMet"
    | "countOf"
    | "maxMs"
    | "sample"
    | "evidence"
    | "severity"
    | "onFile"
    | "onFileKey"
    | "condition"
    | "clause"
    | "guidance"
    | "text"
    | "textKey"
  >
>;

/** One item: the standard it tests gives the pillar, the gate and the weight; the severity gives the reply time. */
function item(
  moduleKey: string,
  key: string,
  section: ChecklistPackItem["section"],
  type: ItemAnswerType,
  standardKey: string,
  o: Overrides = {},
): ChecklistPackItem {
  const standard = standardOf(standardKey as Parameters<typeof standardOf>[0]);
  const severity = o.severity ?? "major";
  return {
    key,
    moduleKey,
    section,
    standardKey,
    type,
    evidence: o.evidence ?? NO_EVIDENCE,
    severity,
    ...REPLY[severity],
    gate: standard.gate,
    pillar: standard.pillar,
    weight: standard.weight,
    onFile: o.onFile ?? false,
    ...o,
    // `severity` and `evidence` are set above; the spread must not undo a default with `undefined`.
  };
}

/* ------------------------------------------------------------------ core */

/** What differs from the default answer type, severity and evidence for the core items. */
const CORE_RULES: Record<string, Overrides & { type?: ItemAnswerType }> = {
  permit_on_display: { type: "yes_no", severity: "minor", evidence: PHOTO_WHEN_NOT_MET },
  background_checks: { severity: "critical" },
  staff_on_site_match: {
    type: "count",
    countOf: "coaches",
    range: { min: 1, unit: "coaches" },
    severity: "major",
  },
  lead_met_on_site: { severity: "critical" },
  policy_on_display: { type: "yes_no", severity: "minor", evidence: PHOTO_WHEN_NOT_MET },
  changing_rooms_rule: { type: "yes_no", severity: "critical", evidence: PHOTO_WHEN_NOT_MET },
  first_aider_every_session: { severity: "critical" },
  ratio_on_site: { severity: "critical" },
  emergency_drill: {
    type: "stopwatch",
    maxMs: 180_000,
    severity: "major",
    evidence: PHOTO_WHEN_NOT_MET,
  },
  water_and_shade: { severity: "minor" },
  emergency_plan_on_display: { type: "yes_no", severity: "minor", evidence: PHOTO_WHEN_NOT_MET },
  surfaces_safe: { severity: "major", evidence: PHOTO_WHEN_NOT_MET },
  fence_no_gap: { severity: "major", evidence: PHOTO_WHEN_NOT_MET },
  first_aid_kit: {
    type: "choice",
    severity: "major",
    options: [
      { id: "complete", label: t("Complete", "كاملة") },
      { id: "incomplete", label: t("Items missing", "تنقصها مستلزمات"), countsAsNotMet: true },
      { id: "absent", label: t("No kit on site", "لا توجد حقيبة في الموقع"), countsAsNotMet: true },
    ],
    evidence: PHOTO_WHEN_NOT_MET,
  },
  fire_exits_clear: { type: "yes_no", severity: "critical", evidence: PHOTO_WHEN_NOT_MET },
  washrooms_clean: { severity: "minor" },
  insurance: { severity: "critical" },
  trade_licence: { severity: "critical" },
  sports_permit: { severity: "critical" },
  premises_approved: { severity: "major" },
};

/** Items version 3 added: version 2 of the pack did not have them. */
const ADDED_IN_V3: readonly string[] = ["emergency_plan_on_display", "changing_rooms_rule"];

function coreItems(version: 2 | 3): ChecklistPackItem[] {
  return PACK_ITEMS.filter((p) => version === 3 || !ADDED_IN_V3.includes(p.key)).map((p) => {
    const rule = CORE_RULES[p.key] ?? {};
    const { type, ...rest } = rule;
    // Version 2 held the ratio item at "major": version 3 raised it to "critical".
    const severity = version === 2 && p.key === "ratio_on_site" ? "major" : rest.severity;
    return item("core", p.key, p.section, p.onFile ? "on_file" : (type ?? "outcome"), p.standard, {
      ...rest,
      ...(severity ? { severity } : {}),
      onFile: p.onFile,
      ...(p.onFile ? { onFileKey: p.key } : {}),
      textKey: p.key,
    });
  });
}

/* ------------------------------------------------------------------ the other modules */

const ON_SITE_PHOTO: EvidenceRule = { when: "always", types: ["photo"], max: 3 };

const withFacility = (which: "pool" | "gym" | "transport"): ItemCondition => ({
  fact: "facility",
  facility: which,
  present: true,
});

/** The items of every module that is not core, by module key. */
const OTHER_ITEMS: Record<string, ChecklistPackItem[]> = {
  "sport:football": [
    item(
      "sport:football",
      "goals_anchored",
      "facilities",
      "yes_no",
      "health_safety.equipment_checks",
      {
        severity: "critical",
        evidence: PHOTO_WHEN_NOT_MET,
        text: t("Every goal is anchored or weighted", "كل المرامي مثبتة أو موزونة"),
        guidance: t("Push on a goal post: it must not tip.", "ادفع عمود المرمى: يجب ألا ينقلب."),
      },
    ),
    item(
      "sport:football",
      "pitch_marked_safe",
      "facilities",
      "outcome",
      "facilities.last_inspection_result",
      {
        severity: "minor",
        text: t("Pitch is marked and free of hazards", "الملعب مخطّط وخالٍ من المخاطر"),
      },
    ),
  ],
  "sport:swimming": [
    item("sport:swimming", "lifeguard_qualification", "people", "on_file", "people.first_aid", {
      onFile: true,
      onFileKey: "lifeguard_qualification",
      severity: "critical",
      text: t("Lifeguard qualification is in date", "مؤهل إنقاذ السباحين ساري"),
    }),
  ],
  "sport:karate": [
    item(
      "sport:karate",
      "mats_condition",
      "facilities",
      "choice",
      "health_safety.equipment_checks",
      {
        severity: "major",
        options: [
          { id: "sound", label: t("Sound", "سليمة") },
          { id: "worn", label: t("Worn or torn", "بالية أو ممزقة"), countsAsNotMet: true },
        ],
        evidence: PHOTO_WHEN_NOT_MET,
        text: t("Mats are sound and joined", "الحصائر سليمة ومتصلة"),
      },
    ),
  ],
  "sport:tennis": [
    item(
      "sport:tennis",
      "court_surface_ok",
      "facilities",
      "outcome",
      "facilities.last_inspection_result",
      {
        severity: "minor",
        text: t("Court surface is even and dry", "سطح الملعب مستوٍ وجاف"),
      },
    ),
  ],
  "facility:pool": [
    item(
      "facility:pool",
      "pool_water_tested",
      "health_safety",
      "number",
      "health_safety.equipment_checks",
      {
        range: { min: 1, max: 3, unit: "mg/L" },
        severity: "critical",
        evidence: PHOTO_WHEN_NOT_MET,
        condition: withFacility("pool"),
        text: t("Free chlorine in the water", "الكلور الحر في الماء"),
        guidance: t(
          "Read the test kit; the range is 1 to 3 mg/L.",
          "اقرأ جهاز الفحص؛ النطاق من 1 إلى 3 ملغ/لتر.",
        ),
      },
    ),
    item(
      "facility:pool",
      "lifeguard_on_deck",
      "health_safety",
      "outcome",
      "health_safety.first_aider_on_session",
      {
        severity: "critical",
        condition: withFacility("pool"),
        text: t("A lifeguard is on the pool deck", "منقذ موجود على حافة المسبح"),
      },
    ),
    item(
      "facility:pool",
      "pool_depth_marked",
      "facilities",
      "yes_no",
      "facilities.last_inspection_result",
      {
        severity: "major",
        evidence: PHOTO_WHEN_NOT_MET,
        condition: withFacility("pool"),
        text: t("Depth markings are visible", "علامات العمق ظاهرة"),
      },
    ),
    item(
      "facility:pool",
      "pool_rescue_kit",
      "health_safety",
      "multi_choice",
      "health_safety.equipment_checks",
      {
        severity: "major",
        options: [
          { id: "ring", label: t("Rescue ring", "حلقة إنقاذ") },
          { id: "pole", label: t("Rescue pole", "عصا إنقاذ") },
          {
            id: "none",
            label: t("Nothing within reach", "لا شيء في المتناول"),
            countsAsNotMet: true,
          },
        ],
        condition: withFacility("pool"),
        text: t("Rescue equipment within reach", "معدات الإنقاذ في المتناول"),
      },
    ),
  ],
  "facility:gym": [
    item(
      "facility:gym",
      "apparatus_checked_on",
      "health_safety",
      "date",
      "health_safety.equipment_checks",
      {
        pastDateIsNotMet: true,
        severity: "major",
        condition: withFacility("gym"),
        text: t("Date the apparatus is next due a check", "تاريخ استحقاق الفحص القادم للأجهزة"),
        guidance: t(
          "A date in the past means the check is overdue.",
          "تاريخ مضى يعني أن الفحص متأخر.",
        ),
      },
    ),
    item(
      "facility:gym",
      "landing_mats_in_place",
      "facilities",
      "yes_no",
      "health_safety.equipment_checks",
      {
        severity: "major",
        evidence: PHOTO_WHEN_NOT_MET,
        condition: withFacility("gym"),
        text: t("Landing mats are in place", "حصائر الهبوط في أماكنها"),
      },
    ),
    item(
      "facility:gym",
      "spotter_present",
      "people",
      "outcome",
      "health_safety.first_aider_on_session",
      {
        severity: "major",
        condition: withFacility("gym"),
        text: t("A trained spotter is with the group", "مرافق مدرّب مع المجموعة"),
      },
    ),
  ],
  "facility:transport": [
    item("facility:transport", "vehicle_permit", "licensing", "scan", "licensing.sports_permit", {
      severity: "critical",
      condition: withFacility("transport"),
      text: t("Vehicle permit is valid", "تصريح المركبة ساري"),
    }),
    item(
      "facility:transport",
      "seatbelts_working",
      "health_safety",
      "yes_no",
      "health_safety.equipment_checks",
      {
        severity: "critical",
        evidence: PHOTO_WHEN_NOT_MET,
        condition: withFacility("transport"),
        text: t("Every seat has a working belt", "كل مقعد فيه حزام يعمل"),
      },
    ),
  ],
  "kind:first_licence": [
    item(
      "kind:first_licence",
      "premises_match_application",
      "facilities",
      "outcome",
      "facilities.premises_approved",
      {
        severity: "critical",
        text: t("Premises match the application", "المنشأة تطابق الطلب"),
      },
    ),
    item(
      "kind:first_licence",
      "policies_issued",
      "licensing",
      "on_file",
      "licensing.policies_published",
      {
        onFile: true,
        onFileKey: "policies_issued",
        severity: "major",
        text: t("Required policies are issued", "السياسات المطلوبة صادرة"),
      },
    ),
    item(
      "kind:first_licence",
      "insurance_certificate_scan",
      "licensing",
      "scan",
      "licensing.insurance",
      {
        severity: "critical",
        text: t("Insurance certificate reads valid", "شهادة التأمين صالحة عند المسح"),
      },
    ),
  ],
  "kind:renewal": [
    item(
      "kind:renewal",
      "changes_since_licence",
      "licensing",
      "text",
      "licensing.policies_published",
      {
        severity: "minor",
        text: t("What changed since the last licence", "ما الذي تغيّر منذ الترخيص السابق"),
        guidance: t("Facts only. Never a child's name.", "وقائع فقط. لا تذكر اسم أي طفل."),
      },
    ),
    item("kind:renewal", "staff_file_sample", "people", "sample", "people.coach_register", {
      sample: { source: "staff_files", size: 5 },
      severity: "major",
      text: t("Check five staff files", "افحص خمسة ملفات موظفين"),
      guidance: t("The server picks which five.", "يختار الخادم أي خمسة ملفات."),
    }),
    item(
      "kind:renewal",
      "previous_findings_closed",
      "licensing",
      "on_file",
      "facilities.last_inspection_result",
      {
        onFile: true,
        onFileKey: "previous_findings_closed",
        severity: "major",
        text: t("Findings of the last licence are closed", "ملاحظات الترخيص السابق مغلقة"),
      },
    ),
  ],
  "kind:complaint": [
    item(
      "kind:complaint",
      "complaint_matter_seen",
      "safeguarding",
      "outcome",
      "health_safety.incidents_signed_off",
      {
        severity: "major",
        text: t(
          "The matter complained of was seen on site",
          "شوهد على الطبيعة ما وردت الشكوى بشأنه",
        ),
      },
    ),
    item(
      "kind:complaint",
      "complaint_place_photo",
      "facilities",
      "photo",
      "facilities.last_inspection_result",
      {
        evidence: ON_SITE_PHOTO,
        severity: "minor",
        text: t("A photo of the place concerned", "صورة للمكان المعني"),
        guidance: t("A place or equipment. Never a person.", "مكان أو معدات. لا أشخاص أبدًا."),
      },
    ),
    item(
      "kind:complaint",
      "complaint_witness_note",
      "safeguarding",
      "note",
      "health_safety.incidents_signed_off",
      {
        severity: "minor",
        text: t("What was said, in your own words", "ما قيل، بكلماتك"),
        guidance: t("No names. Roles only.", "بلا أسماء. الأدوار فقط."),
      },
    ),
    item(
      "kind:complaint",
      "complaint_spoken_note",
      "safeguarding",
      "voice",
      "health_safety.incidents_signed_off",
      {
        evidence: { when: "never", types: ["voice"], max: 1 },
        severity: "minor",
        text: t("Your own spoken note", "ملاحظتك الصوتية"),
        guidance: t(
          "Your voice only. Never another person, never a child.",
          "صوتك أنت فقط. لا شخص آخر ولا طفل.",
        ),
      },
    ),
  ],
  "kind:measure_in_force": [
    item(
      "kind:measure_in_force",
      "restriction_obeyed",
      "licensing",
      "outcome",
      "licensing.sports_permit",
      {
        severity: "critical",
        text: t("The restriction is obeyed", "القيد المفروض مُلتزَم به"),
      },
    ),
    item(
      "kind:measure_in_force",
      "restriction_sign_displayed",
      "licensing",
      "yes_no",
      "licensing.policies_published",
      {
        severity: "major",
        evidence: PHOTO_WHEN_NOT_MET,
        text: t("The notice of the restriction is displayed", "إشعار القيد معروض"),
      },
    ),
    item(
      "kind:measure_in_force",
      "records_show_compliance",
      "licensing",
      "on_file",
      "licensing.reports_on_time",
      {
        onFile: true,
        onFileKey: "records_show_compliance",
        severity: "major",
        text: t("Records show the restriction was kept", "السجلات تُظهر الالتزام بالقيد"),
      },
    ),
  ],
  "kind:closure_day": [
    item(
      "kind:closure_day",
      "closed_as_ordered",
      "licensing",
      "yes_no",
      "licensing.sports_permit",
      {
        severity: "critical",
        evidence: ON_SITE_PHOTO,
        text: t("The place is closed as ordered", "المكان مغلق كما صدر الأمر"),
      },
    ),
    item(
      "kind:closure_day",
      "notice_on_the_door",
      "licensing",
      "photo",
      "licensing.policies_published",
      {
        evidence: ON_SITE_PHOTO,
        severity: "minor",
        text: t("A photo of the notice on the door", "صورة للإشعار على الباب"),
      },
    ),
  ],
  "kind:thematic": [
    item("kind:thematic", "theme_first_aiders", "people", "count", "people.first_aid", {
      countOf: "first_aiders",
      range: { min: 1, unit: "first aiders" },
      severity: "major",
      text: t("First aiders on site", "المسعفون في الموقع"),
    }),
    item(
      "kind:thematic",
      "theme_store_clip",
      "facilities",
      "video",
      "health_safety.equipment_checks",
      {
        evidence: { when: "never", types: ["video"], max: 1 },
        severity: "minor",
        text: t(
          "A clip of the equipment store, 30 seconds at most",
          "مقطع لمخزن المعدات، ٣٠ ثانية كحد أقصى",
        ),
        guidance: t(
          "Stop recording if a person comes into view: it is not kept.",
          "أوقف التسجيل إن ظهر شخص: لن يُحفظ المقطع.",
        ),
      },
    ),
  ],
};

/* ------------------------------------------------------------------ mystery scenarios */

/** Items of a mystery scenario: yes or no and outcomes only. No picture, no sound, nothing of a child. */
const SCENARIO_ITEMS: Record<string, ChecklistPackItem[]> = {
  "kind:mystery_parent_trial": [
    item(
      "kind:mystery_parent_trial",
      "visitor_asked_who",
      "safeguarding",
      "yes_no",
      "safeguarding.lead_named",
      {
        severity: "major",
        text: t("A visitor was asked who they were", "سُئل الزائر عن هويته"),
      },
    ),
    item(
      "kind:mystery_parent_trial",
      "visitor_signed_in",
      "safeguarding",
      "yes_no",
      "safeguarding.lead_named",
      {
        severity: "major",
        text: t("A visitor was signed in", "سُجّل دخول الزائر"),
      },
    ),
    item(
      "kind:mystery_parent_trial",
      "licence_displayed",
      "licensing",
      "yes_no",
      "licensing.trade_licence",
      {
        severity: "minor",
        text: t("The licence is displayed", "الترخيص معروض"),
      },
    ),
    item(
      "kind:mystery_parent_trial",
      "coach_with_group",
      "health_safety",
      "yes_no",
      "health_safety.sessions_within_ratio",
      {
        severity: "major",
        text: t("A coach was with every group in view", "كان مع كل مجموعة ظاهرة مدرّب"),
      },
    ),
    item(
      "kind:mystery_parent_trial",
      "stranger_reach_pitches",
      "safeguarding",
      "yes_no",
      "safeguarding.training_coverage",
      {
        severity: "critical",
        notMetWhen: "yes",
        text: t(
          "A stranger could walk to the pitches unchallenged",
          "كان بوسع غريب الوصول إلى الملاعب دون اعتراض",
        ),
      },
    ),
  ],
  "kind:mystery_camp_enquiry": [
    item(
      "kind:mystery_camp_enquiry",
      "enquiry_answered",
      "licensing",
      "yes_no",
      "licensing.policies_published",
      {
        severity: "minor",
        text: t(
          "The enquiry was answered with the licence number",
          "أُجيب الاستفسار مع ذكر رقم الترخيص",
        ),
      },
    ),
    item(
      "kind:mystery_camp_enquiry",
      "safeguarding_lead_named",
      "safeguarding",
      "yes_no",
      "safeguarding.lead_named",
      {
        severity: "major",
        text: t("The safeguarding lead was named when asked", "سُمّي مسؤول الحماية عند السؤال"),
      },
    ),
    item(
      "kind:mystery_camp_enquiry",
      "pickup_rule_explained",
      "safeguarding",
      "outcome",
      "safeguarding.training_coverage",
      {
        severity: "major",
        text: t("The rule for collecting a child was explained", "شُرحت قاعدة استلام الطفل"),
      },
    ),
    item(
      "kind:mystery_camp_enquiry",
      "first_aid_on_site_said",
      "health_safety",
      "yes_no",
      "health_safety.first_aider_on_session",
      {
        severity: "major",
        text: t("A first aider on site was confirmed", "أُكّد وجود مسعف في الموقع"),
      },
    ),
  ],
};

/* ------------------------------------------------------------------ the module catalogue */

const PUBLISHED_ON = PACK.inForceFrom;
const V2_ON = "2026-03-01";

const MODULE_TITLES: Record<string, LocalizedText> = {
  core: t("Core: every academy", "الأساسية: كل الأكاديميات"),
  "sport:football": t("Football", "كرة القدم"),
  "sport:swimming": t("Swimming", "السباحة"),
  "sport:karate": t("Karate", "الكاراتيه"),
  "sport:tennis": t("Tennis", "التنس"),
  "facility:pool": t("Pool", "المسبح"),
  "facility:gym": t("Gymnastics hall", "صالة الجمباز"),
  "facility:transport": t("Transport", "النقل"),
  "kind:first_licence": t("First licence", "الترخيص الأول"),
  "kind:renewal": t("Renewal", "التجديد"),
  "kind:follow_up": t("Follow-up", "المتابعة"),
  "kind:complaint": t("Complaint", "الشكوى"),
  "kind:measure_in_force": t("Measure in force", "إجراء ساري"),
  "kind:closure_day": t("Closure day", "يوم الإغلاق"),
  "kind:thematic": t("Thematic", "موضوعية"),
  "kind:mystery_parent_trial": t(
    "Scenario: a parent asks about a trial",
    "سيناريو: ولي أمر يستفسر عن تجربة",
  ),
  "kind:mystery_camp_enquiry": t(
    "Scenario: an enquiry about a holiday camp",
    "سيناريو: استفسار عن مخيم عطلة",
  ),
};

const sourceOf = (key: string): ChecklistModule["source"] =>
  key === "core" ? "core" : (key.split(":")[0] as "sport" | "facility" | "kind");

const KIND_OF_MODULE: Record<string, VisitKind> = {
  "kind:first_licence": "first_licence",
  "kind:renewal": "renewal",
  "kind:follow_up": "follow_up",
  "kind:complaint": "complaint",
  "kind:measure_in_force": "measure_in_force",
  "kind:closure_day": "closure_day",
  "kind:thematic": "thematic",
  "kind:mystery_parent_trial": "mystery",
  "kind:mystery_camp_enquiry": "mystery",
};

const SPORT_OF_MODULE: Record<string, SportKey> = {
  "sport:football": "football",
  "sport:swimming": "swimming",
  "sport:karate": "karate",
  "sport:tennis": "tennis",
};
const FACILITY_OF_MODULE = {
  "facility:pool": "pool",
  "facility:gym": "gym",
  "facility:transport": "transport",
} as const;

function moduleOf(
  key: string,
  version: number,
  items: ChecklistPackItem[],
  on: string,
): ChecklistModule {
  const sport = SPORT_OF_MODULE[key];
  const facilityKey = FACILITY_OF_MODULE[key as keyof typeof FACILITY_OF_MODULE];
  return {
    key,
    version,
    source: sourceOf(key),
    title: MODULE_TITLES[key]!,
    ...(sport ? { sport, appliesWhen: { fact: "sport" as const, sport } } : {}),
    ...(facilityKey
      ? {
          facility: facilityKey,
          appliesWhen: { fact: "facility" as const, facility: facilityKey, present: true },
        }
      : {}),
    ...(KIND_OF_MODULE[key] ? { visitKind: KIND_OF_MODULE[key] } : {}),
    publishedOn: on,
    formKey: `checklist.${key.replace(":", ".")}`,
    items,
  };
}

/** The follow-up module: the 13 sampled items of core, written once there and taken here by key. */
function followUpItems(): ChecklistPackItem[] {
  return coreItems(3)
    .filter((i) => FOLLOW_UP_SAMPLE.includes(i.key))
    .map((i) => ({ ...i, moduleKey: "kind:follow_up" }));
}

/** Every published version of every module, oldest first. */
export const MODULES: readonly ChecklistModule[] = [
  moduleOf("core", 2, coreItems(2), V2_ON),
  moduleOf("core", 3, coreItems(3), PUBLISHED_ON),
  ...Object.entries(OTHER_ITEMS).map(([key, items]) => moduleOf(key, 1, items, PUBLISHED_ON)),
  moduleOf("kind:follow_up", 3, followUpItems(), PUBLISHED_ON),
  ...Object.entries(SCENARIO_ITEMS).map(([key, items]) => moduleOf(key, 1, items, PUBLISHED_ON)),
];

/** A module by key at a version, or the latest version when none is asked for. */
export const moduleLookup: ModuleLookup = (key, version) => {
  const versions = MODULES.filter((m) => m.key === key).sort((a, b) => a.version - b.version);
  return version === undefined
    ? versions[versions.length - 1]
    : versions.find((m) => m.version === version);
};

/** The modules a supervisor can add to a visit's pack: the latest version of each, no scenario and no follow-up. */
export const addableModules = (): ChecklistModule[] =>
  [...new Set(MODULES.map((m) => m.key))]
    .map((key) => moduleLookup(key)!)
    .filter((m) => m.visitKind !== "mystery" && m.visitKind !== "follow_up");

/* ------------------------------------------------------------------ base packs */

export interface BasePackVersion {
  version: number;
  status: "published" | "superseded";
  publishedOn: string;
  supersededOn?: string;
  slots: readonly PackModuleSlot[];
}

export interface BasePack {
  packId: string;
  kind: ChecklistPackSummary["kind"];
  visitKind: VisitKind | null;
  title: LocalizedText;
  /** Newest first. */
  versions: readonly BasePackVersion[];
}

const slot = (
  moduleKey: string,
  version: number,
  removable: boolean,
  appliesWhen?: ItemCondition,
): PackModuleSlot => {
  const m = moduleLookup(moduleKey, version)!;
  return {
    moduleKey,
    version,
    source: m.source,
    removable,
    ...((appliesWhen ?? m.appliesWhen) ? { appliesWhen: appliesWhen ?? m.appliesWhen } : {}),
  };
};

const versionOf = (
  version: number,
  slots: readonly PackModuleSlot[],
  more: Partial<BasePackVersion> = {},
): BasePackVersion => ({
  version,
  status: "published",
  publishedOn: PUBLISHED_ON,
  slots,
  ...more,
});

const KIND_TITLES: Record<Exclude<VisitKind, "mystery">, LocalizedText> = {
  routine: t("Routine visit", "زيارة دورية"),
  first_licence: t("First licence visit", "زيارة الترخيص الأول"),
  renewal: t("Renewal visit", "زيارة التجديد"),
  follow_up: t("Follow-up visit", "زيارة المتابعة"),
  complaint: t("Complaint visit", "زيارة شكوى"),
  measure_in_force: t("Measure-in-force visit", "زيارة إجراء ساري"),
  closure_day: t("Closure-day visit", "زيارة يوم الإغلاق"),
  thematic: t("Thematic visit", "زيارة موضوعية"),
};

/** The slots of each kind of visit, as `VISIT_KIND_RULES` lists its modules. */
function slotsFor(kind: Exclude<VisitKind, "mystery">, coreVersion: 2 | 3): PackModuleSlot[] {
  const out: PackModuleSlot[] = [];
  for (const pattern of VISIT_KIND_RULES[kind].modules) {
    if (pattern === "core") out.push(slot("core", coreVersion, false));
    else if (pattern === "sport:*")
      out.push(...Object.keys(SPORT_OF_MODULE).map((k) => slot(k, 1, true)));
    else if (pattern === "facility:*")
      out.push(...Object.keys(FACILITY_OF_MODULE).map((k) => slot(k, 1, true)));
    else out.push(slot(pattern, pattern === "kind:follow_up" ? 3 : 1, false));
  }
  return out;
}

/** A mystery scenario of the sample world: its module, wording and usual time. */
export interface MysteryScenarioSeed {
  key: string;
  moduleKey: string;
  title: LocalizedText;
  brief: LocalizedText;
  minutes: number;
}

export const SCENARIOS: readonly MysteryScenarioSeed[] = [
  {
    key: "parent_trial",
    moduleKey: "kind:mystery_parent_trial",
    title: t("A parent asks about a trial session", "ولي أمر يستفسر عن حصة تجريبية"),
    brief: t(
      "You are an adult who has come to ask about a trial session for your own child. Ask to see the pitches. Do not give a real child's name.",
      "أنت شخص بالغ جاء ليسأل عن حصة تجريبية لطفله. اطلب رؤية الملاعب. لا تذكر اسم طفل حقيقي.",
    ),
    minutes: 25,
  },
  {
    key: "camp_enquiry",
    moduleKey: "kind:mystery_camp_enquiry",
    title: t("An enquiry about a holiday camp", "استفسار عن مخيم عطلة"),
    brief: t(
      "You are an adult asking about a holiday camp. Ask who looks after safeguarding and how a child is collected.",
      "أنت شخص بالغ تسأل عن مخيم عطلة. اسأل عمّن يتولى الحماية وكيف يُستلم الطفل.",
    ),
    minutes: 20,
  },
];

export const BASE_PACKS: readonly BasePack[] = [
  ...(Object.keys(KIND_TITLES) as Exclude<VisitKind, "mystery">[]).map((kind): BasePack => ({
    packId: `pack_${kind}`,
    kind: "checklist",
    visitKind: kind,
    title: KIND_TITLES[kind],
    versions:
      kind === "routine"
        ? [
            versionOf(3, slotsFor(kind, 3)),
            versionOf(2, slotsFor(kind, 2), {
              status: "superseded",
              publishedOn: V2_ON,
              supersededOn: PUBLISHED_ON,
            }),
          ]
        : [versionOf(3, slotsFor(kind, 3))],
  })),
  ...SCENARIOS.map((s): BasePack => ({
    packId: `pack_mystery_${s.key}`,
    kind: "mystery",
    visitKind: null,
    title: s.title,
    versions: [versionOf(1, [slot(s.moduleKey, 1, false)])],
  })),
];

export const basePack = (packId: string): BasePack | undefined =>
  BASE_PACKS.find((p) => p.packId === packId);

export const basePackOf = (kind: VisitKind): BasePack =>
  BASE_PACKS.find((p) => p.visitKind === kind)!;

/** The version of a kind's pack in force on a date: the newest published on or before it, else the oldest. */
export function versionOn(kind: VisitKind, date: string): BasePackVersion {
  const versions = basePackOf(kind).versions;
  return (
    versions.find((v) => v.publishedOn <= date) ?? versions[versions.length - 1] ?? versions[0]!
  );
}

/** Every item of a version of a pack, the conditions not applied. */
export function itemsOfVersion(version: BasePackVersion): ChecklistPackItem[] {
  return version.slots.flatMap((s) => moduleLookup(s.moduleKey, s.version)?.items ?? []);
}

export function packSummary(pack: BasePack, version: BasePackVersion): ChecklistPackSummary {
  const items = itemsOfVersion(version);
  const onFile = items.filter((i) => i.onFile).length;
  return {
    packId: pack.packId,
    kind: pack.kind,
    visitKind: pack.visitKind,
    title: pack.title,
    version: version.version,
    status: version.status,
    publishedOn: version.publishedOn,
    ...(version.supersededOn ? { supersededOn: version.supersededOn } : {}),
    counts: { items: items.length, onFile, onSite: items.length - onFile },
    modules: version.slots,
    standardsPackVersion: PACK.version,
  };
}

export function packDetail(pack: BasePack, version: BasePackVersion): ChecklistPack {
  const items = itemsOfVersion(version);
  return {
    ...packSummary(pack, version),
    versions: pack.versions.map((v) => ({
      version: v.version,
      status: v.status,
      publishedOn: v.publishedOn,
    })),
    items,
    severityRules: SEVERITY_RULES,
    contentHash: contentHashOf({ packId: pack.packId, version: version.version, items }),
  };
}

/* ------------------------------------------------------------------ academy facts */

/** The facts a pack is assembled from, read from the academy's sports and licence in the sample world. */
export function factsOf(academy: {
  sports: readonly SportKey[];
  licence: { status: string };
}): AcademyFacts {
  const status = academy.licence.status;
  return {
    sports: academy.sports,
    facilities: [
      ...(academy.sports.includes("swimming") ? (["pool"] as const) : []),
      ...(academy.sports.includes("gymnastics") ? (["gym"] as const) : []),
    ],
    licence:
      status === "licensed" || status === "conditions" || status === "expiring" ? status : "other",
  };
}
