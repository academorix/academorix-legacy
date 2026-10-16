// Purpose: the fictional DEMO academy (Elite Sports Academy) that fills the brand-kit mock placeholders.
// Scope: apps/reels capture scripts only. Every name here is invented sample data; never a real academy or person.
// Owner: marketing. Secrets: forbidden.

const letters = { en: "ABCDEFGH".split(""), ar: ["أ", "ب", "ج", "د", "هـ", "و", "ز", "ح"] };

const people = {
  athlete: {
    en: [
      "Adam Nasser",
      "Layla Al Mansoori",
      "Yousef Rahman",
      "Zain Aziz",
      "Maya Khoury",
      "Omar Saleh",
      "Noor Khalil",
      "Sami Fares",
    ],
    ar: [
      "آدم ناصر",
      "ليلى المنصوري",
      "يوسف رحمن",
      "زين عزيز",
      "مايا خوري",
      "عمر صالح",
      "نور خليل",
      "سامي فارس",
    ],
  },
  guardian: {
    en: [
      "Sara Nasser",
      "Khalid Al Mansoori",
      "Nadia Rahman",
      "Reem Aziz",
      "Rania Khoury",
      "Karim Saleh",
      "Huda Khalil",
      "Hadi Fares",
    ],
    ar: [
      "سارة ناصر",
      "خالد المنصوري",
      "نادية رحمن",
      "ريم عزيز",
      "رانيا خوري",
      "كريم صالح",
      "هدى خليل",
      "هادي فارس",
    ],
  },
  family: {
    en: ["Nasser", "Al Mansoori", "Rahman", "Aziz", "Khoury", "Saleh"],
    ar: ["عائلة ناصر", "عائلة المنصوري", "عائلة رحمن", "عائلة عزيز", "عائلة خوري", "عائلة صالح"],
  },
  coach: {
    en: ["Lina Park", "Omar Haddad", "Daniel Costa"],
    ar: ["لينا بارك", "عمر حداد", "دانيال كوستا"],
  },
};

const label = {
  athlete: { en: "Athlete", ar: "الرياضي" },
  guardian: { en: "Guardian", ar: "وليّ الأمر" },
  family: { en: "Family", ar: "العائلة" },
  coach: { en: "Coach", ar: "المدرب" },
};

/** Fixed placeholder → demo value, per language. */
export function names(lang) {
  const m = {};
  for (const [kind, byLang] of Object.entries(people))
    byLang[lang].forEach((v, i) => (m[`[${label[kind][lang]} ${letters[lang][i]}]`] = v));
  for (let i = 1; i <= 6; i++) {
    m[`[INV-00${i}]`] = `INV-104${i}`;
    m[`[فاتورة-00${i}]`] = `INV-104${i}`;
  }
  const en = {
    "[Academy]": "Elite Sports Academy",
    "[Branch A]": "Downtown Sports Park",
    "[Branch B]": "Marina Aquatics Centre",
    "[Staff name]": "Farah Al Nuaimi",
    "[AB]": "FN",
    "[Teacher A]": "Hessa Al Suwaidi",
    "[Child 1]": "Adam",
    "[Child 2]": "Layla",
    "[Name]": "Sara",
  };
  const ar = {
    "[الأكاديمية]": "أكاديمية النخبة الرياضية",
    "[الفرع أ]": "مجمّع داون تاون الرياضي",
    "[الفرع ب]": "مركز مارينا للرياضات المائية",
    "[اسم الموظف]": "فرح النعيمي",
    "[أب]": "ف",
    "[المعلم أ]": "حصة السويدي",
    "[الابن 1]": "آدم",
    "[الابن 2]": "ليلى",
    "[الاسم]": "سارة",
  };
  return { ...m, ...(lang === "en" ? en : ar) };
}

/**
 * Per-page values for the repeated placeholders ([N], [Amount], [date], [delta] and their Arabic
 * twins), consumed in document order. Both languages share the order, so one list serves both.
 * A number is an amount in AED, [day, monthIndex] a date, a string is printed as is.
 */
export const sequences = {
  dashboard: ["42", "+8", "91", "+3", 48250, "+12", "9", "3", "3", "3", [13, 10]],
  athletes: ["40", "94", "82", "88", "71", "96", "76", "90", "74", "8", "40"],
  schedule: [[9, 10], [10, 10], [12, 10], [13, 10], [14, 10], [15, 10], "11", "14"],
  payments: [
    48250,
    "61",
    6900,
    "9",
    2850,
    "3",
    450,
    "2",
    [1, 10],
    650,
    [20, 9],
    950,
    [19, 10],
    700,
    [3, 10],
    600,
    [30, 10],
    400,
    [25, 9],
    1200,
  ],
  "m-home": ["7", "10", 650],
  "m-check-in": ["10", "1", "1", "12"],
  "m-payments": [1300, 1300, "4417", [14, 10], 650, [2, 10], 450, [2, 10], 200],
  "sign-in": [],
  "m-schedule": [],
  states: [],
};
