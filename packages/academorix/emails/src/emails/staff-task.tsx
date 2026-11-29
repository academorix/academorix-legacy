import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Staff push by email (spec 054 B5, Requirement 10.3): something in the recipient's scope needs a
 * staff decision. Kind-only on purpose — no child's name, no amount, no medical or incident detail
 * (the template has no field for them); the record opens in the app or console, where access is
 * checked. An incident report is mandatory and says why instead of offering to unsubscribe.
 */
export type StaffTaskKind =
  | "approval_requested"
  | "expense_submitted"
  | "registration_submitted"
  | "clearance_due"
  | "incident_reported_staff";

export interface StaffTaskEmailProps {
  academy: Academy;
  recipientFirstName: string;
  kind: StaffTaskKind;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

type Words = Record<StaffTaskKind, string>;

const copy = bilingual({
  en: {
    subject: {
      approval_requested: "Approval needed",
      expense_submitted: "An expense is waiting for your review",
      registration_submitted: "A new registration is waiting for review",
      clearance_due: "A clearance needs recording",
      incident_reported_staff: "An incident was reported",
    } satisfies Words,
    eyebrow: {
      approval_requested: "Approvals",
      expense_submitted: "Expenses",
      registration_submitted: "Registrations",
      clearance_due: "Medical",
      incident_reported_staff: "Safety",
    } satisfies Words,
    body: {
      approval_requested: "A request is waiting for your decision.",
      expense_submitted: "An expense claim is waiting for you.",
      registration_submitted: "A family asked for a place. The request is waiting for review.",
      clearance_due: "An athlete's clearance needs recording.",
      incident_reported_staff: "An incident was reported. Open the app to read the report.",
    } satisfies Words,
    hi: (n: string) => `Hi ${n},`,
    privacy: "For privacy, the details are only in the app and the console.",
    cta: "Open",
    mandatory: "Incident reports to staff follow the safeguarding rules and can't be turned off.",
  },
  ar: {
    subject: {
      approval_requested: "مطلوب اعتماد",
      expense_submitted: "مصروف بانتظار مراجعتك",
      registration_submitted: "تسجيل جديد بانتظار المراجعة",
      clearance_due: "يلزم تسجيل تصريح طبي",
      incident_reported_staff: "تم الإبلاغ عن حادثة",
    } satisfies Words,
    eyebrow: {
      approval_requested: "الاعتمادات",
      expense_submitted: "المصروفات",
      registration_submitted: "التسجيلات",
      clearance_due: "الشؤون الطبية",
      incident_reported_staff: "السلامة",
    } satisfies Words,
    body: {
      approval_requested: "هناك طلب بانتظار قرارك.",
      expense_submitted: "هناك مطالبة مصروفات بانتظارك.",
      registration_submitted: "طلبت عائلة مقعدًا، والطلب بانتظار المراجعة.",
      clearance_due: "يلزم تسجيل التصريح الطبي لأحد الرياضيين.",
      incident_reported_staff: "تم الإبلاغ عن حادثة. افتح التطبيق لقراءة التقرير.",
    } satisfies Words,
    hi: (n: string) => `مرحباً ${n}،`,
    privacy: "حفاظاً على الخصوصية، التفاصيل متاحة في التطبيق ولوحة التحكم فقط.",
    cta: "فتح",
    mandatory: "تخضع تقارير الحوادث للموظفين لقواعد الحماية ولا يمكن إيقافها.",
  },
  ru: {
    subject: {
      approval_requested: "Нужно одобрение",
      expense_submitted: "Расход ожидает вашей проверки",
      registration_submitted: "Новая регистрация ожидает проверки",
      clearance_due: "Нужно оформить допуск",
      incident_reported_staff: "Сообщение об инциденте",
    } satisfies Words,
    eyebrow: {
      approval_requested: "Одобрения",
      expense_submitted: "Расходы",
      registration_submitted: "Регистрации",
      clearance_due: "Медицина",
      incident_reported_staff: "Безопасность",
    } satisfies Words,
    body: {
      approval_requested: "Запрос ожидает вашего решения.",
      expense_submitted: "Заявка на расход ожидает вас.",
      registration_submitted: "Семья просит место. Заявка ожидает проверки.",
      clearance_due: "Нужно оформить медицинский допуск спортсмена.",
      incident_reported_staff:
        "Поступило сообщение об инциденте. Откройте приложение, чтобы прочитать отчёт.",
    } satisfies Words,
    hi: (n: string) => `Здравствуйте, ${n}!`,
    privacy: "Для сохранения конфиденциальности детали доступны только в приложении и консоли.",
    cta: "Открыть",
    mandatory:
      "Сообщения об инцидентах для сотрудников подчиняются правилам безопасности и не отключаются.",
  },
  hi: {
    subject: {
      approval_requested: "स्वीकृति चाहिए",
      expense_submitted: "एक व्यय आपकी समीक्षा की प्रतीक्षा में है",
      registration_submitted: "एक नया पंजीकरण समीक्षा की प्रतीक्षा में है",
      clearance_due: "एक क्लीयरेंस दर्ज करना है",
      incident_reported_staff: "एक घटना दर्ज की गई",
    },
    eyebrow: {
      approval_requested: "स्वीकृतियाँ",
      expense_submitted: "व्यय",
      registration_submitted: "पंजीकरण",
      clearance_due: "चिकित्सा",
      incident_reported_staff: "सुरक्षा",
    },
    body: {
      approval_requested: "एक अनुरोध आपके निर्णय की प्रतीक्षा में है।",
      expense_submitted: "एक व्यय दावा आपकी प्रतीक्षा में है।",
      registration_submitted: "एक परिवार ने जगह माँगी है। अनुरोध समीक्षा की प्रतीक्षा में है।",
      clearance_due: "एक खिलाड़ी का क्लीयरेंस दर्ज करना है।",
      incident_reported_staff: "एक घटना दर्ज की गई है। रिपोर्ट पढ़ने के लिए ऐप खोलें।",
    },
    hi: (n: string) => `नमस्ते ${n},`,
    privacy: "गोपनीयता के लिए विवरण केवल ऐप और कंसोल में हैं।",
    cta: "खोलें",
    mandatory:
      "कर्मचारियों को भेजी गई घटना रिपोर्टें बाल सुरक्षा नियमों का पालन करती हैं और इन्हें बंद नहीं किया जा सकता।",
  },
  ur: {
    subject: {
      approval_requested: "منظوری درکار ہے",
      expense_submitted: "ایک خرچ آپ کے جائزے کا منتظر ہے",
      registration_submitted: "ایک نئی رجسٹریشن جائزے کی منتظر ہے",
      clearance_due: "ایک کلیئرنس درج کرنی ہے",
      incident_reported_staff: "ایک واقعہ درج کیا گیا",
    },
    eyebrow: {
      approval_requested: "منظوریاں",
      expense_submitted: "اخراجات",
      registration_submitted: "رجسٹریشنز",
      clearance_due: "طبی",
      incident_reported_staff: "حفاظت",
    },
    body: {
      approval_requested: "ایک درخواست آپ کے فیصلے کی منتظر ہے۔",
      expense_submitted: "اخراجات کا ایک دعویٰ آپ کا منتظر ہے۔",
      registration_submitted: "ایک خاندان نے جگہ مانگی ہے۔ درخواست جائزے کی منتظر ہے۔",
      clearance_due: "ایک کھلاڑی کی کلیئرنس درج کرنی ہے۔",
      incident_reported_staff: "ایک واقعہ درج کیا گیا ہے۔ رپورٹ پڑھنے کے لیے ایپ کھولیں۔",
    },
    hi: (n: string) => `السلام علیکم ${n}،`,
    privacy: "رازداری کے لیے تفصیلات صرف ایپ اور کنسول میں ہیں۔",
    cta: "کھولیں",
    mandatory:
      "عملے کو بھیجی گئی واقعے کی رپورٹیں تحفظ اطفال کے قواعد کے تحت ہیں اور انہیں بند نہیں کیا جا سکتا۔",
  },
  bn: {
    subject: {
      approval_requested: "অনুমোদন দরকার",
      expense_submitted: "একটি খরচ আপনার পর্যালোচনার অপেক্ষায়",
      registration_submitted: "একটি নতুন নিবন্ধন পর্যালোচনার অপেক্ষায়",
      clearance_due: "একটি ক্লিয়ারেন্স নথিভুক্ত করতে হবে",
      incident_reported_staff: "একটি ঘটনা জানানো হয়েছে",
    },
    eyebrow: {
      approval_requested: "অনুমোদন",
      expense_submitted: "খরচ",
      registration_submitted: "নিবন্ধন",
      clearance_due: "চিকিৎসা",
      incident_reported_staff: "নিরাপত্তা",
    },
    body: {
      approval_requested: "একটি অনুরোধ আপনার সিদ্ধান্তের অপেক্ষায় আছে।",
      expense_submitted: "একটি খরচের দাবি আপনার অপেক্ষায় আছে।",
      registration_submitted: "একটি পরিবার জায়গা চেয়েছে। অনুরোধটি পর্যালোচনার অপেক্ষায় আছে।",
      clearance_due: "একজন খেলোয়াড়ের ক্লিয়ারেন্স নথিভুক্ত করতে হবে।",
      incident_reported_staff: "একটি ঘটনা জানানো হয়েছে। রিপোর্ট পড়তে অ্যাপটি খুলুন।",
    },
    hi: (n: string) => `নমস্কার ${n},`,
    privacy: "গোপনীয়তার জন্য বিস্তারিত শুধু অ্যাপ ও কনসোলে আছে।",
    cta: "খুলুন",
    mandatory: "কর্মীদের কাছে পাঠানো ঘটনার রিপোর্ট শিশু সুরক্ষা নিয়ম মেনে চলে এবং বন্ধ করা যায় না।",
  },
  ml: {
    subject: {
      approval_requested: "അംഗീകാരം ആവശ്യമാണ്",
      expense_submitted: "ഒരു ചെലവ് നിങ്ങളുടെ പരിശോധനയ്ക്കായി കാത്തിരിക്കുന്നു",
      registration_submitted: "ഒരു പുതിയ രജിസ്ട്രേഷൻ പരിശോധനയ്ക്കായി കാത്തിരിക്കുന്നു",
      clearance_due: "ഒരു ക്ലിയറൻസ് രേഖപ്പെടുത്തണം",
      incident_reported_staff: "ഒരു സംഭവം റിപ്പോർട്ട് ചെയ്തു",
    },
    eyebrow: {
      approval_requested: "അംഗീകാരങ്ങൾ",
      expense_submitted: "ചെലവുകൾ",
      registration_submitted: "രജിസ്ട്രേഷനുകൾ",
      clearance_due: "മെഡിക്കൽ",
      incident_reported_staff: "സുരക്ഷ",
    },
    body: {
      approval_requested: "ഒരു അഭ്യർത്ഥന നിങ്ങളുടെ തീരുമാനത്തിനായി കാത്തിരിക്കുന്നു.",
      expense_submitted: "ഒരു ചെലവ് ക്ലെയിം നിങ്ങൾക്കായി കാത്തിരിക്കുന്നു.",
      registration_submitted: "ഒരു കുടുംബം ഒരു സ്ഥാനം ആവശ്യപ്പെട്ടു. അഭ്യർത്ഥന പരിശോധനയ്ക്കായി കാത്തിരിക്കുന്നു.",
      clearance_due: "ഒരു കായികതാരത്തിന്റെ ക്ലിയറൻസ് രേഖപ്പെടുത്തണം.",
      incident_reported_staff: "ഒരു സംഭവം റിപ്പോർട്ട് ചെയ്തു. റിപ്പോർട്ട് വായിക്കാൻ ആപ്പ് തുറക്കുക.",
    },
    hi: (n: string) => `നമസ്കാരം ${n},`,
    privacy: "സ്വകാര്യതയ്ക്കായി വിശദാംശങ്ങൾ ആപ്പിലും കൺസോളിലും മാത്രമാണ്.",
    cta: "തുറക്കുക",
    mandatory: "സ്റ്റാഫിനുള്ള സംഭവ റിപ്പോർട്ടുകൾ കുട്ടികളുടെ സുരക്ഷാ നിയമങ്ങൾ പാലിക്കുന്നു, അവ ഓഫാക്കാനാവില്ല.",
  },
  fil: {
    subject: {
      approval_requested: "Kailangan ng approval",
      expense_submitted: "May expense na naghihintay ng iyong review",
      registration_submitted: "May bagong registration na naghihintay ng review",
      clearance_due: "May clearance na kailangang itala",
      incident_reported_staff: "May iniulat na insidente",
    },
    eyebrow: {
      approval_requested: "Mga approval",
      expense_submitted: "Mga expense",
      registration_submitted: "Mga registration",
      clearance_due: "Medikal",
      incident_reported_staff: "Kaligtasan",
    },
    body: {
      approval_requested: "May kahilingang naghihintay ng iyong desisyon.",
      expense_submitted: "May expense claim na naghihintay sa iyo.",
      registration_submitted:
        "May pamilyang humingi ng puwesto. Naghihintay ng review ang kahilingan.",
      clearance_due: "Kailangang itala ang clearance ng isang atleta.",
      incident_reported_staff: "May iniulat na insidente. Buksan ang app para basahin ang report.",
    },
    hi: (n: string) => `Kumusta, ${n}!`,
    privacy: "Para sa privacy, nasa app at console lang ang mga detalye.",
    cta: "Buksan",
    mandatory:
      "Sumusunod sa mga patakaran sa pangangalaga ng bata ang mga ulat ng insidente sa staff at hindi ito maaaring i-off.",
  },
  fa: {
    subject: {
      approval_requested: "تأیید لازم است",
      expense_submitted: "یک هزینه منتظر بررسی شماست",
      registration_submitted: "یک ثبت‌نام تازه منتظر بررسی است",
      clearance_due: "یک مجوز پزشکی باید ثبت شود",
      incident_reported_staff: "حادثه‌ای گزارش شد",
    },
    eyebrow: {
      approval_requested: "تأییدها",
      expense_submitted: "هزینه‌ها",
      registration_submitted: "ثبت‌نام‌ها",
      clearance_due: "پزشکی",
      incident_reported_staff: "ایمنی",
    },
    body: {
      approval_requested: "یک درخواست منتظر تصمیم شماست.",
      expense_submitted: "یک درخواست هزینه منتظر شماست.",
      registration_submitted: "خانواده‌ای درخواست جا داده است. درخواست منتظر بررسی است.",
      clearance_due: "مجوز پزشکی یک ورزشکار باید ثبت شود.",
      incident_reported_staff: "حادثه‌ای گزارش شد. برای خواندن گزارش، اپ را باز کنید.",
    },
    hi: (n: string) => `سلام ${n}،`,
    privacy: "برای حفظ حریم خصوصی، جزئیات فقط در اپ و کنسول است.",
    cta: "باز کردن",
    mandatory: "گزارش‌های حادثه برای کارکنان تابع قواعد حفاظت از کودکان است و خاموش نمی‌شود.",
  },
  "zh-Hans": {
    subject: {
      approval_requested: "需要审批",
      expense_submitted: "有一项报销等待你审核",
      registration_submitted: "有一条新的报名待审核",
      clearance_due: "有一项许可需要记录",
      incident_reported_staff: "报告了一起事件",
    },
    eyebrow: {
      approval_requested: "审批",
      expense_submitted: "报销",
      registration_submitted: "报名",
      clearance_due: "医疗",
      incident_reported_staff: "安全",
    },
    body: {
      approval_requested: "有一项请求等待你的决定。",
      expense_submitted: "有一项报销申请等待你处理。",
      registration_submitted: "有家庭申请了名额，申请待审核。",
      clearance_due: "需要记录一名运动员的许可。",
      incident_reported_staff: "报告了一起事件。请打开应用阅读报告。",
    },
    hi: (n: string) => `${n}，你好：`,
    privacy: "出于隐私考虑，详情仅在应用和控制台中提供。",
    cta: "打开",
    mandatory: "发给员工的事件报告遵循儿童保护规则，无法关闭。",
  },
  fr: {
    subject: {
      approval_requested: "Validation requise",
      expense_submitted: "Une note de frais attend votre examen",
      registration_submitted: "Une nouvelle inscription attend d’être examinée",
      clearance_due: "Une autorisation doit être enregistrée",
      incident_reported_staff: "Un incident a été signalé",
    },
    eyebrow: {
      approval_requested: "Validations",
      expense_submitted: "Notes de frais",
      registration_submitted: "Inscriptions",
      clearance_due: "Médical",
      incident_reported_staff: "Sécurité",
    },
    body: {
      approval_requested: "Une demande attend votre décision.",
      expense_submitted: "Une note de frais vous attend.",
      registration_submitted: "Une famille a demandé une place. La demande attend d’être examinée.",
      clearance_due: "L’autorisation d’un athlète doit être enregistrée.",
      incident_reported_staff: "Un incident a été signalé. Ouvrez l’app pour lire le rapport.",
    },
    hi: (n: string) => `Bonjour ${n},`,
    privacy:
      "Pour des raisons de confidentialité, les détails ne figurent que dans l’app et la console.",
    cta: "Ouvrir",
    mandatory:
      "Les rapports d’incident envoyés à l’équipe suivent les règles de protection de l’enfance et ne peuvent pas être désactivés.",
  },
  es: {
    subject: {
      approval_requested: "Aprobación necesaria",
      expense_submitted: "Un gasto espera tu revisión",
      registration_submitted: "Una nueva inscripción espera revisión",
      clearance_due: "Hay que registrar un alta",
      incident_reported_staff: "Se registró un incidente",
    },
    eyebrow: {
      approval_requested: "Aprobaciones",
      expense_submitted: "Gastos",
      registration_submitted: "Inscripciones",
      clearance_due: "Médico",
      incident_reported_staff: "Seguridad",
    },
    body: {
      approval_requested: "Una solicitud espera tu decisión.",
      expense_submitted: "Un gasto te está esperando.",
      registration_submitted: "Una familia pidió una plaza. La solicitud espera revisión.",
      clearance_due: "Hay que registrar el alta de un deportista.",
      incident_reported_staff: "Se registró un incidente. Abre la app para leer el informe.",
    },
    hi: (n: string) => `Hola, ${n}:`,
    privacy: "Por privacidad, los detalles solo están en la app y en la consola.",
    cta: "Abrir",
    mandatory:
      "Los informes de incidentes al personal siguen las normas de protección infantil y no se pueden desactivar.",
  },
  "pt-BR": {
    subject: {
      approval_requested: "Aprovação necessária",
      expense_submitted: "Uma despesa aguarda sua análise",
      registration_submitted: "Uma nova matrícula aguarda análise",
      clearance_due: "Uma liberação precisa ser registrada",
      incident_reported_staff: "Um incidente foi registrado",
    },
    eyebrow: {
      approval_requested: "Aprovações",
      expense_submitted: "Despesas",
      registration_submitted: "Matrículas",
      clearance_due: "Médico",
      incident_reported_staff: "Segurança",
    },
    body: {
      approval_requested: "Uma solicitação aguarda sua decisão.",
      expense_submitted: "Um reembolso de despesa aguarda você.",
      registration_submitted: "Uma família pediu uma vaga. A solicitação aguarda análise.",
      clearance_due: "A liberação de um atleta precisa ser registrada.",
      incident_reported_staff: "Um incidente foi registrado. Abra o app para ler o relatório.",
    },
    hi: (n: string) => `Olá, ${n},`,
    privacy: "Por privacidade, os detalhes estão apenas no app e no console.",
    cta: "Abrir",
    mandatory:
      "Relatórios de incidente para a equipe seguem as regras de proteção infantil e não podem ser desativados.",
  },
  de: {
    subject: {
      approval_requested: "Freigabe nötig",
      expense_submitted: "Eine Spesenabrechnung wartet auf Ihre Prüfung",
      registration_submitted: "Eine neue Anmeldung wartet auf Prüfung",
      clearance_due: "Eine Sportfreigabe muss erfasst werden",
      incident_reported_staff: "Ein Vorfall wurde gemeldet",
    },
    eyebrow: {
      approval_requested: "Freigaben",
      expense_submitted: "Spesen",
      registration_submitted: "Anmeldungen",
      clearance_due: "Medizin",
      incident_reported_staff: "Sicherheit",
    },
    body: {
      approval_requested: "Eine Anfrage wartet auf Ihre Entscheidung.",
      expense_submitted: "Eine Spesenabrechnung wartet auf Sie.",
      registration_submitted:
        "Eine Familie hat um einen Platz gebeten. Die Anfrage wartet auf Prüfung.",
      clearance_due: "Die Sportfreigabe eines Athleten muss erfasst werden.",
      incident_reported_staff:
        "Ein Vorfall wurde gemeldet. Öffnen Sie die App, um den Bericht zu lesen.",
    },
    hi: (n: string) => `Hallo ${n},`,
    privacy: "Aus Datenschutzgründen stehen die Details nur in der App und in der Konsole.",
    cta: "Öffnen",
    mandatory:
      "Vorfallberichte an das Team folgen den Kinderschutzregeln und können nicht abgeschaltet werden.",
  },
  tr: {
    subject: {
      approval_requested: "Onay gerekiyor",
      expense_submitted: "Bir masraf incelemenizi bekliyor",
      registration_submitted: "Yeni bir kayıt incelenmeyi bekliyor",
      clearance_due: "Bir sağlık onayının kaydedilmesi gerekiyor",
      incident_reported_staff: "Bir olay bildirildi",
    },
    eyebrow: {
      approval_requested: "Onaylar",
      expense_submitted: "Masraflar",
      registration_submitted: "Kayıtlar",
      clearance_due: "Sağlık",
      incident_reported_staff: "Güvenlik",
    },
    body: {
      approval_requested: "Bir talep kararınızı bekliyor.",
      expense_submitted: "Bir masraf talebi sizi bekliyor.",
      registration_submitted: "Bir aile yer talep etti. Talep incelenmeyi bekliyor.",
      clearance_due: "Bir sporcunun sağlık onayının kaydedilmesi gerekiyor.",
      incident_reported_staff: "Bir olay bildirildi. Raporu okumak için uygulamayı açın.",
    },
    hi: (n: string) => `Merhaba ${n},`,
    privacy: "Gizlilik nedeniyle ayrıntılar yalnızca uygulamada ve konsolda.",
    cta: "Aç",
    mandatory: "Personele giden olay raporları çocuk koruma kurallarına tabidir ve kapatılamaz.",
  },
});

export const subject = (p: StaffTaskEmailProps) => copy(p.locale).subject[p.kind];

export default function StaffTaskEmail(p: StaffTaskEmailProps) {
  const t = copy(p.locale);
  const incident = p.kind === "incident_reported_staff";
  return (
    <Layout
      academy={p.academy}
      preview={t.body[p.kind]}
      locale={p.locale}
      preferencesUrl={incident ? null : p.preferencesUrl}
      mandatoryReason={incident ? t.mandatory : null}
      eyebrow={{ label: t.eyebrow[p.kind], tone: incident ? "warning" : "neutral" }}
    >
      <Title>{t.subject[p.kind]}</Title>
      <Paragraph>{`${t.hi(p.recipientFirstName)} ${t.body[p.kind]}`}</Paragraph>
      <Paragraph muted>{t.privacy}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

StaffTaskEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Omar",
  kind: "expense_submitted",
  url: "https://console.academorix.com/finance/expenses",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies StaffTaskEmailProps;
