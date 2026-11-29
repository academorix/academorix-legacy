import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Steps, Title, Who } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale, type FullCopy } from "../core/i18n";
import { personName } from "../core/names";

export type StaffInviteRole =
  | "coach"
  | "head_coach"
  | "front_desk"
  | "admin"
  | "branch_manager"
  | "finance"
  | "medical";

/** An academy invites a staff member (iam `createStaffInvite`). From the academy, powered by us. */
export interface StaffInviteEmailProps {
  academy: Academy;
  /** The inviter as they named themselves; null, empty or an address reads "Someone at <academy>". */
  inviterName: string | null;
  /** The inviter's public user id (`usr_…`): their cast head in the who row. Never a name. */
  inviterId?: string | null;
  inviteeFirstName: string;
  role: StaffInviteRole;
  /** A custom role's own name (ADR 0032): shown instead of a built-in role word. */
  roleName?: string;
  /** The accept link — carries the invite token: never logged. */
  acceptUrl: string;
  expiresInDays: number;
  locale?: EmailLocale;
}

const SOMEONE: FullCopy<(academy: string) => string> = {
  en: (academy) => `Someone at ${academy}`,
  ar: (academy) => `أحد أعضاء ${academy}`,
  ru: (academy) => `Сотрудник ${academy}`,

  hi: (academy) => `${academy} का कोई सदस्य`,
  ur: (academy) => `${academy} کا کوئی رکن`,
  bn: (academy) => `${academy}-এর একজন সদস্য`,
  ml: (academy) => `${academy}-ലെ ഒരാൾ`,
  fil: (academy) => `Isang kasapi ng ${academy}`,
  fa: (academy) => `یکی از اعضای ${academy}`,
  "zh-Hans": (academy) => `${academy} 的一位成员`,
  fr: (academy) => `Un membre de ${academy}`,
  es: (academy) => `Alguien de ${academy}`,
  "pt-BR": (academy) => `Alguém de ${academy}`,
  de: (academy) => `Jemand von ${academy}`,
  tr: (academy) => `${academy} ekibinden biri`,
};

/** Who invited: their name, or "Someone at <academy>" when the account has none yet. */
const inviter = (p: StaffInviteEmailProps) =>
  personName(p.inviterName) ?? (SOMEONE[p.locale ?? "en"] ?? SOMEONE.en)(p.academy.name);

const copy = bilingual({
  en: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} invited you to join ${p.academy.name} on Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Join ${p.academy.name} as ${word("en", p)}. The invite works for ${p.expiresInDays} days.`,
    eyebrow: "Staff invite",
    title: (academy: string) => `Join ${academy}`,
    greeting: (n: string) => (n ? `Hi ${n},` : "Hi,"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} invited you to join ${p.academy.name} on Academorix as ${word("en", p)}.`,
    invitedYou: "Invited you",
    steps: (p: StaffInviteEmailProps) => [
      `Accept the invite within ${p.expiresInDays} days.`,
      "Sign in, or create your account, with this email address.",
      `You join ${p.academy.name} as ${word("en", p)}.`,
    ],
    cta: "Accept the invite",
    note: "Not expecting this? You can ignore it — nothing happens unless you accept.",
    reason: (p: StaffInviteEmailProps) =>
      `You're getting this because ${inviter(p)} invited this address to ${p.academy.name}.`,
  },
  ar: {
    subject: (p: StaffInviteEmailProps) =>
      `دعاك ${inviter(p)} للانضمام إلى ${p.academy.name} على Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `انضم إلى ${p.academy.name} بصفة ${word("ar", p)}. تعمل الدعوة لمدة ${p.expiresInDays} أيام.`,
    eyebrow: "دعوة فريق العمل",
    title: (academy: string) => `انضم إلى ${academy}`,
    greeting: (n: string) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: (p: StaffInviteEmailProps) =>
      `دعاك ${inviter(p)} للانضمام إلى ${p.academy.name} على Academorix بصفة ${word("ar", p)}.`,
    invitedYou: "صاحب الدعوة",
    steps: (p: StaffInviteEmailProps) => [
      `اقبل الدعوة خلال ${p.expiresInDays} أيام.`,
      "سجّل الدخول، أو أنشئ حسابك، بعنوان البريد الإلكتروني هذا.",
      `تنضم إلى ${p.academy.name} بصفة ${word("ar", p)}.`,
    ],
    cta: "قبول الدعوة",
    note: "لا تتوقع هذه الدعوة؟ يمكنك تجاهلها — لن يحدث شيء ما لم تقبلها.",
    reason: (p: StaffInviteEmailProps) =>
      `تصلك هذه الرسالة لأن ${inviter(p)} دعا هذا العنوان إلى ${p.academy.name}.`,
  },
  ru: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} пригласил вас присоединиться к ${p.academy.name} в Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Присоединитесь к ${p.academy.name} как ${word("ru", p)}. Приглашение действительно ${p.expiresInDays} дней.`,
    eyebrow: "Приглашение персонала",
    title: (academy: string) => `Присоединиться к ${academy}`,
    greeting: (n: string) => (n ? `Привет, ${n}!` : "Здравствуйте!"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} пригласил вас присоединиться к ${p.academy.name} в Academorix как ${word("ru", p)}.`,
    invitedYou: "Приглашает вас",
    steps: (p: StaffInviteEmailProps) => [
      `Примите приглашение в течение ${p.expiresInDays} дней.`,
      "Войдите или создайте учётную запись с этим адресом электронной почты.",
      `Вы присоединитесь к ${p.academy.name} как ${word("ru", p)}.`,
    ],
    cta: "Принять приглашение",
    note: "Не ожидали приглашения? Вы можете его проигнорировать — ничего не произойдёт, пока вы не примете его.",
    reason: (p: StaffInviteEmailProps) =>
      `Вы получили это письмо, потому что ${inviter(p)} пригласил этот адрес в ${p.academy.name}.`,
  },

  hi: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} ने आपको Academorix पर ${p.academy.name} से जुड़ने के लिए आमंत्रित किया है`,
    preview: (p: StaffInviteEmailProps) =>
      `${p.academy.name} से ${word("hi", p)} के रूप में जुड़ें। यह आमंत्रण ${p.expiresInDays} दिनों तक मान्य है।`,
    eyebrow: "स्टाफ़ आमंत्रण",
    title: (academy: string) => `${academy} से जुड़ें`,
    greeting: (n: string) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} ने आपको Academorix पर ${p.academy.name} में ${word("hi", p)} के रूप में जुड़ने के लिए आमंत्रित किया है।`,
    invitedYou: "आपको आमंत्रित किया",
    steps: (p: StaffInviteEmailProps) => [
      `${p.expiresInDays} दिनों के भीतर आमंत्रण स्वीकार करें।`,
      "इसी ईमेल पते से साइन इन करें या अपना खाता बनाएँ।",
      `आप ${p.academy.name} से ${word("hi", p)} के रूप में जुड़ेंगे।`,
    ],
    cta: "आमंत्रण स्वीकार करें",
    note: "इसकी उम्मीद नहीं थी? आप इसे अनदेखा कर सकते हैं — जब तक आप स्वीकार नहीं करते, कुछ नहीं होगा।",
    reason: (p: StaffInviteEmailProps) =>
      `आपको यह ईमेल इसलिए मिला है क्योंकि ${inviter(p)} ने इस पते को ${p.academy.name} में आमंत्रित किया है।`,
  },
  ur: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} نے آپ کو Academorix پر ${p.academy.name} میں شامل ہونے کی دعوت دی ہے`,
    preview: (p: StaffInviteEmailProps) =>
      `${p.academy.name} میں ${word("ur", p)} کے طور پر شامل ہوں۔ یہ دعوت ${p.expiresInDays} دن تک کارآمد ہے۔`,
    eyebrow: "عملے کی دعوت",
    title: (academy: string) => `${academy} میں شامل ہوں`,
    greeting: (n: string) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} نے آپ کو Academorix پر ${p.academy.name} میں ${word("ur", p)} کے طور پر شامل ہونے کی دعوت دی ہے۔`,
    invitedYou: "آپ کو دعوت دی",
    steps: (p: StaffInviteEmailProps) => [
      `${p.expiresInDays} دن کے اندر دعوت قبول کریں۔`,
      "اسی ای میل پتے سے سائن ان کریں یا اپنا اکاؤنٹ بنائیں۔",
      `آپ ${p.academy.name} میں ${word("ur", p)} کے طور پر شامل ہوں گے۔`,
    ],
    cta: "دعوت قبول کریں",
    note: "اس کی توقع نہیں تھی؟ آپ اسے نظر انداز کر سکتے ہیں — جب تک آپ قبول نہ کریں، کچھ نہیں ہوگا۔",
    reason: (p: StaffInviteEmailProps) =>
      `آپ کو یہ ای میل اس لیے ملی ہے کہ ${inviter(p)} نے اس پتے کو ${p.academy.name} میں مدعو کیا ہے۔`,
  },
  bn: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} আপনাকে Academorix-এ ${p.academy.name}-এ যোগ দিতে আমন্ত্রণ জানিয়েছেন`,
    preview: (p: StaffInviteEmailProps) =>
      `${word("bn", p)} হিসেবে ${p.academy.name}-এ যোগ দিন। আমন্ত্রণটি ${p.expiresInDays} দিন বৈধ।`,
    eyebrow: "স্টাফ আমন্ত্রণ",
    title: (academy: string) => `${academy}-এ যোগ দিন`,
    greeting: (n: string) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} আপনাকে Academorix-এ ${word("bn", p)} হিসেবে ${p.academy.name}-এ যোগ দিতে আমন্ত্রণ জানিয়েছেন।`,
    invitedYou: "আপনাকে আমন্ত্রণ জানিয়েছেন",
    steps: (p: StaffInviteEmailProps) => [
      `${p.expiresInDays} দিনের মধ্যে আমন্ত্রণটি গ্রহণ করুন।`,
      "এই ইমেল ঠিকানা দিয়ে সাইন ইন করুন, অথবা অ্যাকাউন্ট তৈরি করুন।",
      `আপনি ${word("bn", p)} হিসেবে ${p.academy.name}-এ যোগ দেবেন।`,
    ],
    cta: "আমন্ত্রণ গ্রহণ করুন",
    note: "এটি প্রত্যাশা করেননি? উপেক্ষা করতে পারেন — আপনি গ্রহণ না করলে কিছুই হবে না।",
    reason: (p: StaffInviteEmailProps) =>
      `আপনি এটি পাচ্ছেন কারণ ${inviter(p)} এই ঠিকানাটিকে ${p.academy.name}-এ আমন্ত্রণ জানিয়েছেন।`,
  },
  ml: {
    subject: (p: StaffInviteEmailProps) =>
      `Academorix-ൽ ${p.academy.name}-ൽ ചേരാൻ ${inviter(p)} നിങ്ങളെ ക്ഷണിച്ചു`,
    preview: (p: StaffInviteEmailProps) =>
      `${word("ml", p)} ആയി ${p.academy.name}-ൽ ചേരുക. ക്ഷണം ${p.expiresInDays} ദിവസം സാധുവാണ്.`,
    eyebrow: "സ്റ്റാഫ് ക്ഷണം",
    title: (academy: string) => `${academy}-ൽ ചേരുക`,
    greeting: (n: string) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    body: (p: StaffInviteEmailProps) =>
      `Academorix-ൽ ${word("ml", p)} ആയി ${p.academy.name}-ൽ ചേരാൻ ${inviter(p)} നിങ്ങളെ ക്ഷണിച്ചു.`,
    invitedYou: "നിങ്ങളെ ക്ഷണിച്ചു",
    steps: (p: StaffInviteEmailProps) => [
      `${p.expiresInDays} ദിവസത്തിനുള്ളിൽ ക്ഷണം സ്വീകരിക്കുക.`,
      "ഈ ഇമെയിൽ വിലാസം ഉപയോഗിച്ച് സൈൻ ഇൻ ചെയ്യുക, അല്ലെങ്കിൽ അക്കൗണ്ട് സൃഷ്ടിക്കുക.",
      `നിങ്ങൾ ${word("ml", p)} ആയി ${p.academy.name}-ൽ ചേരും.`,
    ],
    cta: "ക്ഷണം സ്വീകരിക്കുക",
    note: "ഇത് പ്രതീക്ഷിച്ചിരുന്നില്ലേ? അവഗണിക്കാം — നിങ്ങൾ സ്വീകരിക്കാതെ ഒന്നും സംഭവിക്കില്ല.",
    reason: (p: StaffInviteEmailProps) =>
      `${inviter(p)} ഈ വിലാസം ${p.academy.name}-ലേക്ക് ക്ഷണിച്ചതിനാലാണ് നിങ്ങൾക്ക് ഇത് ലഭിക്കുന്നത്.`,
  },
  fil: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} ang nag-imbita sa iyo na sumali sa ${p.academy.name} sa Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Sumali sa ${p.academy.name} bilang ${word("fil", p)}. May bisa ang imbitasyon nang ${p.expiresInDays} araw.`,
    eyebrow: "Imbitasyon sa staff",
    title: (academy: string) => `Sumali sa ${academy}`,
    greeting: (n: string) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} ang nag-imbita sa iyo na sumali sa ${p.academy.name} sa Academorix bilang ${word("fil", p)}.`,
    invitedYou: "Nag-imbita sa iyo",
    steps: (p: StaffInviteEmailProps) => [
      `Tanggapin ang imbitasyon sa loob ng ${p.expiresInDays} araw.`,
      "Mag-sign in, o gumawa ng account, gamit ang email address na ito.",
      `Sasali ka sa ${p.academy.name} bilang ${word("fil", p)}.`,
    ],
    cta: "Tanggapin ang imbitasyon",
    note: "Hindi mo ito inaasahan? Maaari mo itong balewalain — walang mangyayari hangga't hindi mo tinatanggap.",
    reason: (p: StaffInviteEmailProps) =>
      `Natanggap mo ito dahil ${inviter(p)} ang nag-imbita sa address na ito sa ${p.academy.name}.`,
  },
  fa: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} شما را برای پیوستن به ${p.academy.name} در Academorix دعوت کرده است`,
    preview: (p: StaffInviteEmailProps) =>
      `به‌عنوان ${word("fa", p)} به ${p.academy.name} بپیوندید. این دعوت ${p.expiresInDays} روز اعتبار دارد.`,
    eyebrow: "دعوت کارکنان",
    title: (academy: string) => `به ${academy} بپیوندید`,
    greeting: (n: string) => (n ? `سلام ${n}،` : "سلام،"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} شما را دعوت کرده است تا به‌عنوان ${word("fa", p)} در Academorix به ${p.academy.name} بپیوندید.`,
    invitedYou: "شما را دعوت کرد",
    steps: (p: StaffInviteEmailProps) => [
      `ظرف ${p.expiresInDays} روز دعوت را بپذیرید.`,
      "با همین نشانی ایمیل وارد شوید یا حساب بسازید.",
      `به‌عنوان ${word("fa", p)} به ${p.academy.name} می‌پیوندید.`,
    ],
    cta: "پذیرفتن دعوت",
    note: "انتظارش را نداشتید؟ می‌توانید نادیده‌اش بگیرید — تا نپذیرید، اتفاقی نمی‌افتد.",
    reason: (p: StaffInviteEmailProps) =>
      `این ایمیل را دریافت کرده‌اید چون ${inviter(p)} این نشانی را به ${p.academy.name} دعوت کرده است.`,
  },
  "zh-Hans": {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} 邀请你在 Academorix 上加入 ${p.academy.name}`,
    preview: (p: StaffInviteEmailProps) =>
      `以${word("zh-Hans", p)}身份加入 ${p.academy.name}。邀请在 ${p.expiresInDays} 天内有效。`,
    eyebrow: "员工邀请",
    title: (academy: string) => `加入 ${academy}`,
    greeting: (n: string) => (n ? `${n}，你好：` : "你好："),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} 邀请你以${word("zh-Hans", p)}身份在 Academorix 上加入 ${p.academy.name}。`,
    invitedYou: "邀请了你",
    steps: (p: StaffInviteEmailProps) => [
      `请在 ${p.expiresInDays} 天内接受邀请。`,
      "使用此邮箱地址登录或创建账户。",
      `你将以${word("zh-Hans", p)}身份加入 ${p.academy.name}。`,
    ],
    cta: "接受邀请",
    note: "没有预料到这封邮件？可以忽略——除非你接受，否则不会有任何变化。",
    reason: (p: StaffInviteEmailProps) =>
      `你收到这封邮件，是因为 ${inviter(p)} 邀请此地址加入 ${p.academy.name}。`,
  },
  fr: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} vous invite à rejoindre ${p.academy.name} sur Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Rejoignez ${p.academy.name} en tant que ${word("fr", p)}. L’invitation est valable ${p.expiresInDays} jours.`,
    eyebrow: "Invitation de l’équipe",
    title: (academy: string) => `Rejoindre ${academy}`,
    greeting: (n: string) => (n ? `Bonjour ${n},` : "Bonjour,"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} vous invite à rejoindre ${p.academy.name} sur Academorix en tant que ${word("fr", p)}.`,
    invitedYou: "Vous invite",
    steps: (p: StaffInviteEmailProps) => [
      `Acceptez l’invitation dans les ${p.expiresInDays} jours.`,
      "Connectez-vous, ou créez votre compte, avec cette adresse e-mail.",
      `Vous rejoignez ${p.academy.name} en tant que ${word("fr", p)}.`,
    ],
    cta: "Accepter l’invitation",
    note: "Vous ne vous y attendiez pas ? Vous pouvez l’ignorer : rien ne se passe tant que vous n’acceptez pas.",
    reason: (p: StaffInviteEmailProps) =>
      `Vous recevez cet e-mail parce que ${inviter(p)} a invité cette adresse à rejoindre ${p.academy.name}.`,
  },
  es: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} te ha invitado a unirte a ${p.academy.name} en Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Únete a ${p.academy.name} como ${word("es", p)}. La invitación es válida durante ${p.expiresInDays} días.`,
    eyebrow: "Invitación al equipo",
    title: (academy: string) => `Únete a ${academy}`,
    greeting: (n: string) => (n ? `Hola, ${n}:` : "Hola:"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} te ha invitado a unirte a ${p.academy.name} en Academorix como ${word("es", p)}.`,
    invitedYou: "Te ha invitado",
    steps: (p: StaffInviteEmailProps) => [
      `Acepta la invitación en un plazo de ${p.expiresInDays} días.`,
      "Inicia sesión, o crea tu cuenta, con esta dirección de correo.",
      `Te unirás a ${p.academy.name} como ${word("es", p)}.`,
    ],
    cta: "Aceptar la invitación",
    note: "¿No lo esperabas? Puedes ignorarlo: no pasará nada a menos que aceptes.",
    reason: (p: StaffInviteEmailProps) =>
      `Recibes este correo porque ${inviter(p)} invitó esta dirección a ${p.academy.name}.`,
  },
  "pt-BR": {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} convidou você para participar de ${p.academy.name} no Academorix`,
    preview: (p: StaffInviteEmailProps) =>
      `Participe de ${p.academy.name} como ${word("pt-BR", p)}. O convite vale por ${p.expiresInDays} dias.`,
    eyebrow: "Convite para a equipe",
    title: (academy: string) => `Participe de ${academy}`,
    greeting: (n: string) => (n ? `Olá, ${n},` : "Olá,"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} convidou você para participar de ${p.academy.name} no Academorix como ${word("pt-BR", p)}.`,
    invitedYou: "Convidou você",
    steps: (p: StaffInviteEmailProps) => [
      `Aceite o convite em até ${p.expiresInDays} dias.`,
      "Entre, ou crie sua conta, com este endereço de e-mail.",
      `Você vai participar de ${p.academy.name} como ${word("pt-BR", p)}.`,
    ],
    cta: "Aceitar o convite",
    note: "Não esperava por isso? Pode ignorar — nada acontece a menos que você aceite.",
    reason: (p: StaffInviteEmailProps) =>
      `Você está recebendo este e-mail porque ${inviter(p)} convidou este endereço para ${p.academy.name}.`,
  },
  de: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} hat Sie eingeladen, ${p.academy.name} auf Academorix beizutreten`,
    preview: (p: StaffInviteEmailProps) =>
      `Treten Sie ${p.academy.name} als ${word("de", p)} bei. Die Einladung gilt ${p.expiresInDays} Tage.`,
    eyebrow: "Einladung ins Team",
    title: (academy: string) => `${academy} beitreten`,
    greeting: (n: string) => (n ? `Hallo ${n},` : "Hallo,"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} hat Sie eingeladen, ${p.academy.name} auf Academorix als ${word("de", p)} beizutreten.`,
    invitedYou: "Hat Sie eingeladen",
    steps: (p: StaffInviteEmailProps) => [
      `Nehmen Sie die Einladung innerhalb von ${p.expiresInDays} Tagen an.`,
      "Melden Sie sich mit dieser E-Mail-Adresse an oder erstellen Sie ein Konto.",
      `Sie treten ${p.academy.name} als ${word("de", p)} bei.`,
    ],
    cta: "Einladung annehmen",
    note: "Nicht erwartet? Sie können sie ignorieren – ohne Ihre Zustimmung passiert nichts.",
    reason: (p: StaffInviteEmailProps) =>
      `Sie erhalten diese E-Mail, weil ${inviter(p)} diese Adresse zu ${p.academy.name} eingeladen hat.`,
  },
  tr: {
    subject: (p: StaffInviteEmailProps) =>
      `${inviter(p)} sizi Academorix'te ${p.academy.name} ekibine katılmaya davet etti`,
    preview: (p: StaffInviteEmailProps) =>
      `${p.academy.name} ekibine ${word("tr", p)} olarak katılın. Davet ${p.expiresInDays} gün geçerlidir.`,
    eyebrow: "Personel daveti",
    title: (academy: string) => `${academy} ekibine katılın`,
    greeting: (n: string) => (n ? `Merhaba ${n},` : "Merhaba,"),
    body: (p: StaffInviteEmailProps) =>
      `${inviter(p)} sizi Academorix'te ${p.academy.name} ekibine ${word("tr", p)} olarak katılmaya davet etti.`,
    invitedYou: "Sizi davet etti",
    steps: (p: StaffInviteEmailProps) => [
      `Daveti ${p.expiresInDays} gün içinde kabul edin.`,
      "Bu e-posta adresiyle oturum açın veya hesap oluşturun.",
      `${p.academy.name} ekibine ${word("tr", p)} olarak katılacaksınız.`,
    ],
    cta: "Daveti kabul et",
    note: "Beklemiyor muydunuz? Yok sayabilirsiniz — kabul etmedikçe hiçbir şey olmaz.",
    reason: (p: StaffInviteEmailProps) =>
      `Bu e-postayı, ${inviter(p)} bu adresi ${p.academy.name} ekibine davet ettiği için alıyorsunuz.`,
  },
});

const roleWord: FullCopy<Record<StaffInviteRole, string>> = {
  en: {
    coach: "a coach",
    head_coach: "a head coach",
    front_desk: "front desk",
    admin: "an admin",
    branch_manager: "a branch manager",
    finance: "finance staff",
    medical: "medical staff",
  },
  ar: {
    coach: "مدرّب",
    head_coach: "مدرّب رئيسي",
    front_desk: "موظف استقبال",
    admin: "مسؤول",
    branch_manager: "مدير فرع",
    finance: "موظف مالية",
    medical: "طاقم طبي",
  },
  ru: {
    coach: "тренер",
    head_coach: "главный тренер",
    front_desk: "ресепшн",
    admin: "администратор",
    branch_manager: "управляющий филиалом",
    finance: "сотрудник финансов",
    medical: "медицинский сотрудник",
  },

  hi: {
    coach: "कोच",
    head_coach: "हेड कोच",
    front_desk: "फ़्रंट डेस्क",
    admin: "एडमिन",
    branch_manager: "ब्रांच मैनेजर",
    finance: "वित्त स्टाफ़",
    medical: "मेडिकल स्टाफ़",
  },
  ur: {
    coach: "کوچ",
    head_coach: "ہیڈ کوچ",
    front_desk: "فرنٹ ڈیسک",
    admin: "ایڈمن",
    branch_manager: "برانچ منیجر",
    finance: "مالیاتی عملہ",
    medical: "طبی عملہ",
  },
  bn: {
    coach: "কোচ",
    head_coach: "হেড কোচ",
    front_desk: "ফ্রন্ট ডেস্ক",
    admin: "অ্যাডমিন",
    branch_manager: "ব্রাঞ্চ ম্যানেজার",
    finance: "ফিন্যান্স স্টাফ",
    medical: "মেডিক্যাল স্টাফ",
  },
  ml: {
    coach: "കോച്ച്",
    head_coach: "ഹെഡ് കോച്ച്",
    front_desk: "ഫ്രണ്ട് ഡെസ്ക്",
    admin: "അഡ്മിൻ",
    branch_manager: "ബ്രാഞ്ച് മാനേജർ",
    finance: "ഫിനാൻസ് സ്റ്റാഫ്",
    medical: "മെഡിക്കൽ സ്റ്റാഫ്",
  },
  fil: {
    coach: "coach",
    head_coach: "head coach",
    front_desk: "front desk",
    admin: "admin",
    branch_manager: "branch manager",
    finance: "tauhan sa pananalapi",
    medical: "tauhang medikal",
  },
  fa: {
    coach: "مربی",
    head_coach: "سرمربی",
    front_desk: "کارمند پذیرش",
    admin: "مدیر سیستم",
    branch_manager: "مدیر شعبه",
    finance: "کارمند مالی",
    medical: "کادر پزشکی",
  },
  "zh-Hans": {
    coach: "教练",
    head_coach: "主教练",
    front_desk: "前台",
    admin: "管理员",
    branch_manager: "分部经理",
    finance: "财务人员",
    medical: "医务人员",
  },
  fr: {
    coach: "entraîneur",
    head_coach: "entraîneur principal",
    front_desk: "agent d’accueil",
    admin: "administrateur",
    branch_manager: "responsable de site",
    finance: "membre de l’équipe financière",
    medical: "membre de l’équipe médicale",
  },
  es: {
    coach: "entrenador",
    head_coach: "entrenador principal",
    front_desk: "recepción",
    admin: "administrador",
    branch_manager: "responsable de sede",
    finance: "personal de finanzas",
    medical: "personal médico",
  },
  "pt-BR": {
    coach: "treinador",
    head_coach: "treinador principal",
    front_desk: "recepção",
    admin: "administrador",
    branch_manager: "gerente de unidade",
    finance: "equipe financeira",
    medical: "equipe médica",
  },
  de: {
    coach: "Trainer",
    head_coach: "Cheftrainer",
    front_desk: "Empfang",
    admin: "Admin",
    branch_manager: "Standortleitung",
    finance: "Finanzteam",
    medical: "medizinisches Personal",
  },
  tr: {
    coach: "antrenör",
    head_coach: "baş antrenör",
    front_desk: "resepsiyon",
    admin: "yönetici",
    branch_manager: "şube müdürü",
    finance: "finans personeli",
    medical: "sağlık personeli",
  },
};

const word = (l: EmailLocale, p: StaffInviteEmailProps): string =>
  p.roleName
    ? l === "en"
      ? `a ${p.roleName}`
      : p.roleName
    : ((roleWord[l] ?? roleWord.en)[p.role] ?? p.role);

export const subject = (p: StaffInviteEmailProps) => copy(p.locale).subject(p);

export default function StaffInviteEmail(p: StaffInviteEmailProps) {
  const t = copy(p.locale);
  const inviterName = personName(p.inviterName);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      mandatoryReason={t.reason(p)}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
      markup={emailMarkup(t.preview(p), { type: "ViewAction", name: t.cta, url: p.acceptUrl })}
    >
      <Title>{t.title(p.academy.name)}</Title>
      <Paragraph>{t.greeting(personName(p.inviteeFirstName) ?? "")}</Paragraph>
      <Paragraph>{t.body(p)}</Paragraph>
      {/* The inviter as a person, only when the account has a real name. */}
      {inviterName ? <Who name={inviterName} line={t.invitedYou} publicId={p.inviterId} /> : null}
      <Cta href={p.acceptUrl}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.acceptUrl} />
      <Steps items={t.steps(p)} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

StaffInviteEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  inviterName: "Reem Aziz",
  inviterId: "usr_preview_reem",
  inviteeFirstName: "Omar",
  role: "coach",
  acceptUrl: "https://console.academorix.com/invite/accept?token=preview",
  expiresInDays: 7,
} satisfies StaffInviteEmailProps;
