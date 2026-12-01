import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Documents & forms → a child's guardians: a document is expiring, a copy was returned, or a form
 * is waiting to be signed. Sent only to the child's guardians (AGENTS.md PII: documents).
 */
export interface DocumentRequestEmailProps {
  academy: Academy;
  recipientFirstName: string;
  kind: "expiring" | "rejected" | "signature";
  athleteFirstName: string;
  /** "Passport", "Medical consent form" — the document or form. */
  documentLabel: string;
  /** Expiring: pre-formatted expiry date. Signature: pre-formatted due date. */
  dateLabel?: string | null;
  /** Rejected: the staff member's reason (shown as written). */
  reason?: string | null;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

type Kind = DocumentRequestEmailProps["kind"];

const copy = bilingual({
  en: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName}'s ${p.documentLabel.toLowerCase()} is expiring`,
      rejected: (p: DocumentRequestEmailProps) =>
        `A new copy of ${p.athleteFirstName}'s ${p.documentLabel.toLowerCase()} is needed`,
      signature: (p: DocumentRequestEmailProps) => `Please sign: ${p.documentLabel}`,
    } satisfies Record<Kind, (p: DocumentRequestEmailProps) => string>,
    eyebrow: {
      expiring: "Document expiring",
      rejected: "New copy needed",
      signature: "Signature needed",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Hi ${n}, ${p.athleteFirstName}'s ${p.documentLabel.toLowerCase()} is expiring. Upload a renewed copy so training isn't interrupted.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Hi ${n}, the academy couldn't accept the copy of ${p.athleteFirstName}'s ${p.documentLabel.toLowerCase()} you uploaded. Please upload a new one.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Hi ${n}, ${p.documentLabel} for ${p.athleteFirstName} is waiting for your signature.`,
    } satisfies Record<Kind, (n: string, p: DocumentRequestEmailProps) => string>,
    athlete: "Athlete",
    document: "Document",
    expires: "Expires",
    due: "Sign by",
    reason: "Reason",
    cta: {
      expiring: "Upload a new copy",
      rejected: "Upload a new copy",
      signature: "Review and sign",
    },
  },
  ar: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `تقترب صلاحية ${p.documentLabel} الخاص بـ ${p.athleteFirstName} من الانتهاء`,
      rejected: (p: DocumentRequestEmailProps) =>
        `مطلوب نسخة جديدة من ${p.documentLabel} الخاص بـ ${p.athleteFirstName}`,
      signature: (p: DocumentRequestEmailProps) => `يُرجى التوقيع: ${p.documentLabel}`,
    } satisfies Record<Kind, (p: DocumentRequestEmailProps) => string>,
    eyebrow: {
      expiring: "مستند تنتهي صلاحيته",
      rejected: "مطلوب نسخة جديدة",
      signature: "مطلوب توقيع",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `مرحباً ${n}، تقترب صلاحية ${p.documentLabel} الخاص بـ ${p.athleteFirstName} من الانتهاء. ارفع نسخة مجددة كي لا تتوقف التمارين.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `مرحباً ${n}، لم تتمكن الأكاديمية من قبول نسخة ${p.documentLabel} الخاص بـ ${p.athleteFirstName} التي رفعتها. يُرجى رفع نسخة جديدة.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `مرحباً ${n}، ينتظر ${p.documentLabel} الخاص بـ ${p.athleteFirstName} توقيعك.`,
    } satisfies Record<Kind, (n: string, p: DocumentRequestEmailProps) => string>,
    athlete: "الرياضي",
    document: "المستند",
    expires: "تنتهي الصلاحية",
    due: "وقّع قبل",
    reason: "السبب",
    cta: { expiring: "رفع نسخة جديدة", rejected: "رفع نسخة جديدة", signature: "المراجعة والتوقيع" },
  },
  ru: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `Срок действия документа ${p.documentLabel} для ${p.athleteFirstName} истекает`,
      rejected: (p: DocumentRequestEmailProps) =>
        `Требуется новая копия документа ${p.documentLabel} для ${p.athleteFirstName}`,
      signature: (p: DocumentRequestEmailProps) => `Пожалуйста, подпишите: ${p.documentLabel}`,
    } satisfies Record<Kind, (p: DocumentRequestEmailProps) => string>,
    eyebrow: {
      expiring: "Документ истекает",
      rejected: "Требуется новая копия",
      signature: "Требуется подпись",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Привет, ${n}! Срок действия документа ${p.documentLabel} для ${p.athleteFirstName} истекает. Загрузите обновлённую копию, чтобы тренировки не прерывались.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Привет, ${n}! Академия не смогла принять копию документа ${p.documentLabel} для ${p.athleteFirstName}, которую вы загрузили. Пожалуйста, загрузите новую.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Привет, ${n}! Документ ${p.documentLabel} для ${p.athleteFirstName} ожидает вашей подписи.`,
    } satisfies Record<Kind, (n: string, p: DocumentRequestEmailProps) => string>,
    athlete: "Спортсмен",
    document: "Документ",
    expires: "Истекает",
    due: "Подписать до",
    reason: "Причина",
    cta: {
      expiring: "Загрузить новую копию",
      rejected: "Загрузить новую копию",
      signature: "Проверить и подписать",
    },
  },
  hi: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName} का ${p.documentLabel} समाप्त होने वाला है`,
      rejected: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName} के ${p.documentLabel} की नई कॉपी चाहिए`,
      signature: (p: DocumentRequestEmailProps) => `कृपया हस्ताक्षर करें: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "दस्तावेज़ समाप्त होने वाला है",
      rejected: "नई कॉपी चाहिए",
      signature: "हस्ताक्षर चाहिए",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `नमस्ते ${n}, ${p.athleteFirstName} का ${p.documentLabel} समाप्त होने वाला है। नवीनीकृत कॉपी अपलोड करें ताकि प्रशिक्षण न रुके।`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `नमस्ते ${n}, आपने ${p.athleteFirstName} के ${p.documentLabel} की जो कॉपी अपलोड की थी, अकादमी उसे स्वीकार नहीं कर सकी। कृपया नई कॉपी अपलोड करें।`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `नमस्ते ${n}, ${p.athleteFirstName} के लिए ${p.documentLabel} आपके हस्ताक्षर की प्रतीक्षा में है।`,
    },
    athlete: "खिलाड़ी",
    document: "दस्तावेज़",
    expires: "समाप्ति",
    due: "हस्ताक्षर की अंतिम तिथि",
    reason: "कारण",
    cta: {
      expiring: "नई कॉपी अपलोड करें",
      rejected: "नई कॉपी अपलोड करें",
      signature: "देखें और हस्ताक्षर करें",
    },
  },
  ur: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName} کا ${p.documentLabel} ختم ہونے والا ہے`,
      rejected: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName} کے ${p.documentLabel} کی نئی کاپی درکار ہے`,
      signature: (p: DocumentRequestEmailProps) => `براہ کرم دستخط کریں: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "دستاویز کی میعاد ختم ہو رہی ہے",
      rejected: "نئی کاپی درکار ہے",
      signature: "دستخط درکار ہیں",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `السلام علیکم ${n}، ${p.athleteFirstName} کا ${p.documentLabel} ختم ہونے والا ہے۔ تجدید شدہ کاپی اپ لوڈ کریں تاکہ تربیت میں رکاوٹ نہ آئے۔`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `السلام علیکم ${n}، آپ نے ${p.athleteFirstName} کے ${p.documentLabel} کی جو کاپی اپ لوڈ کی تھی، اکیڈمی اسے قبول نہیں کر سکی۔ براہ کرم نئی کاپی اپ لوڈ کریں۔`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `السلام علیکم ${n}، ${p.athleteFirstName} کے لیے ${p.documentLabel} آپ کے دستخط کا منتظر ہے۔`,
    },
    athlete: "کھلاڑی",
    document: "دستاویز",
    expires: "میعاد ختم",
    due: "دستخط کی آخری تاریخ",
    reason: "وجہ",
    cta: {
      expiring: "نئی کاپی اپ لوڈ کریں",
      rejected: "نئی کاپی اپ لوڈ کریں",
      signature: "دیکھیں اور دستخط کریں",
    },
  },
  bn: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName}-এর ${p.documentLabel}-এর মেয়াদ শেষ হতে চলেছে`,
      rejected: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName}-এর ${p.documentLabel}-এর একটি নতুন কপি দরকার`,
      signature: (p: DocumentRequestEmailProps) => `অনুগ্রহ করে স্বাক্ষর করুন: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "নথির মেয়াদ শেষ হচ্ছে",
      rejected: "নতুন কপি দরকার",
      signature: "স্বাক্ষর দরকার",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `নমস্কার ${n}, ${p.athleteFirstName}-এর ${p.documentLabel}-এর মেয়াদ শেষ হতে চলেছে। প্রশিক্ষণ যাতে বন্ধ না হয়, তাই নবায়ন করা কপি আপলোড করুন।`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `নমস্কার ${n}, আপনি ${p.athleteFirstName}-এর ${p.documentLabel}-এর যে কপি আপলোড করেছিলেন, একাডেমি তা গ্রহণ করতে পারেনি। অনুগ্রহ করে একটি নতুন কপি আপলোড করুন।`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `নমস্কার ${n}, ${p.athleteFirstName}-এর জন্য ${p.documentLabel} আপনার স্বাক্ষরের অপেক্ষায় আছে।`,
    },
    athlete: "খেলোয়াড়",
    document: "নথি",
    expires: "মেয়াদ শেষ",
    due: "স্বাক্ষরের শেষ তারিখ",
    reason: "কারণ",
    cta: {
      expiring: "নতুন কপি আপলোড করুন",
      rejected: "নতুন কপি আপলোড করুন",
      signature: "দেখে স্বাক্ষর করুন",
    },
  },
  ml: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName}-ന്റെ ${p.documentLabel} കാലഹരണപ്പെടാറായി`,
      rejected: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName}-ന്റെ ${p.documentLabel}-ന്റെ പുതിയ പകർപ്പ് ആവശ്യമാണ്`,
      signature: (p: DocumentRequestEmailProps) => `ദയവായി ഒപ്പിടുക: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "രേഖ കാലഹരണപ്പെടുന്നു",
      rejected: "പുതിയ പകർപ്പ് ആവശ്യമാണ്",
      signature: "ഒപ്പ് ആവശ്യമാണ്",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `നമസ്കാരം ${n}, ${p.athleteFirstName}-ന്റെ ${p.documentLabel} കാലഹരണപ്പെടാറായി. പരിശീലനം തടസ്സപ്പെടാതിരിക്കാൻ പുതുക്കിയ പകർപ്പ് അപ്‌ലോഡ് ചെയ്യുക.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `നമസ്കാരം ${n}, നിങ്ങൾ അപ്‌ലോഡ് ചെയ്ത ${p.athleteFirstName}-ന്റെ ${p.documentLabel} പകർപ്പ് അക്കാദമിക്ക് സ്വീകരിക്കാനായില്ല. ദയവായി പുതിയൊരെണ്ണം അപ്‌ലോഡ് ചെയ്യുക.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `നമസ്കാരം ${n}, ${p.athleteFirstName}-നുള്ള ${p.documentLabel} നിങ്ങളുടെ ഒപ്പിനായി കാത്തിരിക്കുന്നു.`,
    },
    athlete: "കായികതാരം",
    document: "രേഖ",
    expires: "കാലാവധി",
    due: "ഒപ്പിടേണ്ട അവസാന തീയതി",
    reason: "കാരണം",
    cta: {
      expiring: "പുതിയ പകർപ്പ് അപ്‌ലോഡ് ചെയ്യുക",
      rejected: "പുതിയ പകർപ്പ് അപ്‌ലോഡ് ചെയ്യുക",
      signature: "പരിശോധിച്ച് ഒപ്പിടുക",
    },
  },
  fil: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `Mag-e-expire na ang ${p.documentLabel.toLowerCase()} ni ${p.athleteFirstName}`,
      rejected: (p: DocumentRequestEmailProps) =>
        `Kailangan ng bagong kopya ng ${p.documentLabel.toLowerCase()} ni ${p.athleteFirstName}`,
      signature: (p: DocumentRequestEmailProps) => `Pakipirmahan: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "Mag-e-expire na ang dokumento",
      rejected: "Kailangan ng bagong kopya",
      signature: "Kailangan ng pirma",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Kumusta, ${n}! Mag-e-expire na ang ${p.documentLabel.toLowerCase()} ni ${p.athleteFirstName}. Mag-upload ng bagong kopya para hindi maantala ang training.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Kumusta, ${n}! Hindi matanggap ng academy ang kopya ng ${p.documentLabel.toLowerCase()} ni ${p.athleteFirstName} na in-upload mo. Paki-upload ng bago.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Kumusta, ${n}! Naghihintay ng iyong pirma ang ${p.documentLabel} para kay ${p.athleteFirstName}.`,
    },
    athlete: "Atleta",
    document: "Dokumento",
    expires: "Mag-e-expire",
    due: "Pirmahan bago ang",
    reason: "Dahilan",
    cta: {
      expiring: "Mag-upload ng bagong kopya",
      rejected: "Mag-upload ng bagong kopya",
      signature: "Suriin at pirmahan",
    },
  },
  fa: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `${p.documentLabel} ${p.athleteFirstName} رو به انقضاست`,
      rejected: (p: DocumentRequestEmailProps) =>
        `نسخه جدیدی از ${p.documentLabel} ${p.athleteFirstName} لازم است`,
      signature: (p: DocumentRequestEmailProps) => `لطفاً امضا کنید: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "مدرک رو به انقضا",
      rejected: "نسخه جدید لازم است",
      signature: "امضا لازم است",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `سلام ${n}، ${p.documentLabel} ${p.athleteFirstName} رو به انقضاست. نسخه تمدیدشده را بارگذاری کنید تا تمرین‌ها متوقف نشود.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `سلام ${n}، آکادمی نتوانست نسخه‌ای از ${p.documentLabel} ${p.athleteFirstName} را که بارگذاری کرده بودید بپذیرد. لطفاً نسخه جدیدی بارگذاری کنید.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `سلام ${n}، ${p.documentLabel} برای ${p.athleteFirstName} منتظر امضای شماست.`,
    },
    athlete: "ورزشکار",
    document: "مدرک",
    expires: "تاریخ انقضا",
    due: "مهلت امضا",
    reason: "دلیل",
    cta: {
      expiring: "بارگذاری نسخه جدید",
      rejected: "بارگذاری نسخه جدید",
      signature: "بررسی و امضا",
    },
  },
  "zh-Hans": {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName} 的${p.documentLabel}即将过期`,
      rejected: (p: DocumentRequestEmailProps) =>
        `需要重新提交 ${p.athleteFirstName} 的${p.documentLabel}`,
      signature: (p: DocumentRequestEmailProps) => `请签署：${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "文件即将过期",
      rejected: "需要新副本",
      signature: "需要签名",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `${n}，你好：${p.athleteFirstName} 的${p.documentLabel}即将过期。请上传更新后的副本，以免训练中断。`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `${n}，你好：你上传的 ${p.athleteFirstName} 的${p.documentLabel}副本未被学院接受。请重新上传。`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `${n}，你好：${p.athleteFirstName} 的${p.documentLabel}正在等待你签署。`,
    },
    athlete: "运动员",
    document: "文件",
    expires: "到期日",
    due: "签署截止",
    reason: "原因",
    cta: {
      expiring: "上传新副本",
      rejected: "上传新副本",
      signature: "查看并签署",
    },
  },
  fr: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `Le document « ${p.documentLabel} » de ${p.athleteFirstName} expire bientôt`,
      rejected: (p: DocumentRequestEmailProps) =>
        `Une nouvelle copie du document « ${p.documentLabel} » de ${p.athleteFirstName} est nécessaire`,
      signature: (p: DocumentRequestEmailProps) => `À signer : ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "Document bientôt expiré",
      rejected: "Nouvelle copie nécessaire",
      signature: "Signature requise",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Bonjour ${n}, le document « ${p.documentLabel} » de ${p.athleteFirstName} expire bientôt. Téléversez une copie à jour pour que l’entraînement ne soit pas interrompu.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Bonjour ${n}, l’académie n’a pas pu accepter la copie du document « ${p.documentLabel} » de ${p.athleteFirstName} que vous avez envoyée. Merci d’en téléverser une nouvelle.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Bonjour ${n}, le document « ${p.documentLabel} » pour ${p.athleteFirstName} attend votre signature.`,
    },
    athlete: "Athlète",
    document: "Document",
    expires: "Expire le",
    due: "À signer avant le",
    reason: "Motif",
    cta: {
      expiring: "Téléverser une nouvelle copie",
      rejected: "Téléverser une nouvelle copie",
      signature: "Consulter et signer",
    },
  },
  es: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `El documento «${p.documentLabel}» de ${p.athleteFirstName} está por vencer`,
      rejected: (p: DocumentRequestEmailProps) =>
        `Se necesita una nueva copia del documento «${p.documentLabel}» de ${p.athleteFirstName}`,
      signature: (p: DocumentRequestEmailProps) => `Firma pendiente: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "Documento por vencer",
      rejected: "Se necesita una nueva copia",
      signature: "Firma pendiente",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Hola, ${n}: el documento «${p.documentLabel}» de ${p.athleteFirstName} está por vencer. Sube una copia renovada para que los entrenamientos no se interrumpan.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Hola, ${n}: la academia no pudo aceptar la copia del documento «${p.documentLabel}» de ${p.athleteFirstName} que subiste. Sube una nueva, por favor.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Hola, ${n}: el documento «${p.documentLabel}» de ${p.athleteFirstName} espera tu firma.`,
    },
    athlete: "Deportista",
    document: "Documento",
    expires: "Vence",
    due: "Firmar antes del",
    reason: "Motivo",
    cta: {
      expiring: "Subir una nueva copia",
      rejected: "Subir una nueva copia",
      signature: "Revisar y firmar",
    },
  },
  "pt-BR": {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `O documento “${p.documentLabel}” de ${p.athleteFirstName} está vencendo`,
      rejected: (p: DocumentRequestEmailProps) =>
        `É preciso uma nova cópia do documento “${p.documentLabel}” de ${p.athleteFirstName}`,
      signature: (p: DocumentRequestEmailProps) => `Assinatura pendente: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "Documento vencendo",
      rejected: "Nova cópia necessária",
      signature: "Assinatura necessária",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Olá, ${n}! O documento “${p.documentLabel}” de ${p.athleteFirstName} está vencendo. Envie uma cópia renovada para que os treinos não sejam interrompidos.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Olá, ${n}! A academia não pôde aceitar a cópia do documento “${p.documentLabel}” de ${p.athleteFirstName} que você enviou. Envie uma nova, por favor.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Olá, ${n}! O documento “${p.documentLabel}” de ${p.athleteFirstName} aguarda sua assinatura.`,
    },
    athlete: "Atleta",
    document: "Documento",
    expires: "Vence em",
    due: "Assinar até",
    reason: "Motivo",
    cta: {
      expiring: "Enviar nova cópia",
      rejected: "Enviar nova cópia",
      signature: "Revisar e assinar",
    },
  },
  de: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `Das Dokument „${p.documentLabel}“ von ${p.athleteFirstName} läuft bald ab`,
      rejected: (p: DocumentRequestEmailProps) =>
        `Neue Kopie nötig: „${p.documentLabel}“ von ${p.athleteFirstName}`,
      signature: (p: DocumentRequestEmailProps) => `Bitte unterschreiben: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "Dokument läuft ab",
      rejected: "Neue Kopie nötig",
      signature: "Unterschrift nötig",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Hallo ${n}, das Dokument „${p.documentLabel}“ von ${p.athleteFirstName} läuft bald ab. Laden Sie eine erneuerte Kopie hoch, damit das Training nicht unterbrochen wird.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Hallo ${n}, die Akademie konnte die hochgeladene Kopie des Dokuments „${p.documentLabel}“ von ${p.athleteFirstName} nicht annehmen. Bitte laden Sie eine neue hoch.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Hallo ${n}, das Dokument „${p.documentLabel}“ für ${p.athleteFirstName} wartet auf Ihre Unterschrift.`,
    },
    athlete: "Athlet",
    document: "Dokument",
    expires: "Läuft ab am",
    due: "Unterschreiben bis",
    reason: "Grund",
    cta: {
      expiring: "Neue Kopie hochladen",
      rejected: "Neue Kopie hochladen",
      signature: "Prüfen und unterschreiben",
    },
  },
  tr: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName} için “${p.documentLabel}” belgesinin süresi doluyor`,
      rejected: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName} için “${p.documentLabel}” belgesinin yeni bir kopyası gerekiyor`,
      signature: (p: DocumentRequestEmailProps) => `Lütfen imzalayın: ${p.documentLabel}`,
    },
    eyebrow: {
      expiring: "Belgenin süresi doluyor",
      rejected: "Yeni kopya gerekiyor",
      signature: "İmza gerekiyor",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Merhaba ${n}, ${p.athleteFirstName} için “${p.documentLabel}” belgesinin süresi doluyor. Antrenmanların aksamaması için yenilenmiş bir kopya yükleyin.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Merhaba ${n}, ${p.athleteFirstName} için yüklediğiniz “${p.documentLabel}” kopyası akademi tarafından kabul edilemedi. Lütfen yeni bir kopya yükleyin.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Merhaba ${n}, ${p.athleteFirstName} için “${p.documentLabel}” imzanızı bekliyor.`,
    },
    athlete: "Sporcu",
    document: "Belge",
    expires: "Son geçerlilik",
    due: "Son imza tarihi",
    reason: "Neden",
    cta: {
      expiring: "Yeni kopya yükle",
      rejected: "Yeni kopya yükle",
      signature: "İncele ve imzala",
    },
  },
});

export const subject = (p: DocumentRequestEmailProps) => copy(p.locale).subject[p.kind](p);

export default function DocumentRequestEmail(p: DocumentRequestEmailProps) {
  const t = copy(p.locale);
  const rows: (readonly [string, string])[] = [
    [t.athlete, p.athleteFirstName],
    [t.document, p.documentLabel],
    ...(p.dateLabel && p.kind !== "rejected"
      ? [[p.kind === "expiring" ? t.expires : t.due, p.dateLabel] as const]
      : []),
    ...(p.reason && p.kind === "rejected" ? [[t.reason, p.reason] as const] : []),
  ];
  return (
    <Layout
      academy={p.academy}
      preview={subject(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow[p.kind], tone: p.kind === "signature" ? "neutral" : "warning" }}
      // The description is the kind's label, never the subject: the subject names the child and the document.
      markup={emailMarkup(t.eyebrow[p.kind], {
        type: "ViewAction",
        name: t.cta[p.kind],
        url: p.url,
      })}
    >
      <Title>{subject(p)}</Title>
      <Paragraph>{t.body[p.kind](p.recipientFirstName, p)}</Paragraph>
      <Facts locale={p.locale} rows={rows} />
      <Cta href={p.url}>{t.cta[p.kind]}</Cta>
    </Layout>
  );
}

DocumentRequestEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Sara",
  kind: "expiring",
  athleteFirstName: "Adam",
  documentLabel: "Passport",
  dateLabel: "15 Oct 2026",
  url: "https://console.academorix.com/documents",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies DocumentRequestEmailProps;
