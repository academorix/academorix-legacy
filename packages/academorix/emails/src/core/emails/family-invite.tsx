import { Layout, type Academy } from "../components/layout";
import { Cta, LinkFallback, Note, Paragraph, Steps, Title } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * An academy invites a guardian to claim their child's record (people, spec 052). From the
 * academy, powered by us. Names no child: the address may be a typo, and the person behind it
 * must not learn who the child is before they prove the inbox and claim.
 */
export interface FamilyInviteEmailProps {
  academy: Academy;
  /** The join link — carries the invite token: never logged. */
  joinUrl: string;
  expiresInDays: number;
  locale?: EmailLocale;
  /**
   * ACA-2775: an invitation to the athlete's OWN login (`athlete_self`), not a guardian's: the
   * words speak to the athlete. Still names no child and no other person.
   */
  forAthlete?: boolean;
}

/** The athlete's own invitation: what differs from a guardian's. */
interface SelfCopy {
  eyebrow: string;
  preview: (p: FamilyInviteEmailProps) => string;
  body: (p: FamilyInviteEmailProps) => string;
  seeLine: string;
  reason: (p: FamilyInviteEmailProps) => string;
}

const copy = bilingual({
  en: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} invited you to Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `Join ${p.academy.name}'s family app. The link works for ${p.expiresInDays} days.`,
    eyebrow: "Family invite",
    title: (academy: string) => `Join ${academy}`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} added this address as a parent or guardian.`,
    steps: (days: number) => [
      `Open the link within ${days} days.`,
      "We send a sign-in code to this address to confirm it's you.",
      "See schedules, payments and updates in one place.",
    ],
    cta: "Join the academy",
    note: "Not you, or don't know this academy? Open the link and choose “This isn't me” — the academy is told and nothing is shared.",
    reason: (p: FamilyInviteEmailProps) =>
      `You're getting this because ${p.academy.name} entered this address for a family.`,
  },
  ar: {
    subject: (p: FamilyInviteEmailProps) => `دعتك ${p.academy.name} إلى أكاديموريكس`,
    preview: (p: FamilyInviteEmailProps) =>
      `انضم إلى تطبيق العائلة في ${p.academy.name}. يعمل الرابط لمدة ${p.expiresInDays} أيام.`,
    eyebrow: "دعوة العائلة",
    title: (academy: string) => `انضم إلى ${academy}`,
    body: (p: FamilyInviteEmailProps) => `أضافت ${p.academy.name} هذا العنوان بصفته وليّ أمر.`,
    steps: (days: number) => [
      `افتح الرابط خلال ${days} أيام.`,
      "سنرسل رمز دخول إلى هذا العنوان للتأكد من أنه لك.",
      "شاهد المواعيد والمدفوعات والتحديثات في مكان واحد.",
    ],
    cta: "الانضمام إلى الأكاديمية",
    note: "لست المقصود أو لا تعرف هذه الأكاديمية؟ افتح الرابط واختر «لست أنا» — سنبلغ الأكاديمية ولن نشارك أي شيء.",
    reason: (p: FamilyInviteEmailProps) =>
      `تصلك هذه الرسالة لأن ${p.academy.name} أدخلت هذا العنوان لعائلة.`,
  },
  ru: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} приглашает вас в Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `Присоединяйтесь к семейному приложению ${p.academy.name}. Ссылка действует ${p.expiresInDays} дней.`,
    eyebrow: "Приглашение для семьи",
    title: (academy: string) => `Присоединиться к ${academy}`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} указала этот адрес как адрес родителя или опекуна.`,
    steps: (days: number) => [
      `Откройте ссылку в течение ${days} дней.`,
      "Мы отправим на этот адрес код входа, чтобы убедиться, что это вы.",
      "Смотрите расписание, оплаты и новости в одном месте.",
    ],
    cta: "Присоединиться",
    note: "Это не вы или вы не знаете эту академию? Откройте ссылку и выберите «Это не я» — академия получит уведомление, и ничего не будет передано.",
    reason: (p: FamilyInviteEmailProps) =>
      `Вы получили это письмо, потому что ${p.academy.name} указала этот адрес для семьи.`,
  },
  hi: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} ने आपको Academorix पर आमंत्रित किया है`,
    preview: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} के फ़ैमिली ऐप से जुड़ें। लिंक ${p.expiresInDays} दिनों तक काम करेगा।`,
    eyebrow: "परिवार आमंत्रण",
    title: (academy: string) => `${academy} से जुड़ें`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} ने इस पते को माता-पिता या अभिभावक के रूप में जोड़ा है।`,
    steps: (days: number) => [
      `${days} दिनों के भीतर लिंक खोलें।`,
      "यह पुष्टि करने के लिए कि यह आप ही हैं, हम इस पते पर एक साइन-इन कोड भेजते हैं।",
      "शेड्यूल, भुगतान और अपडेट एक ही जगह देखें।",
    ],
    cta: "अकादमी से जुड़ें",
    note: "आप नहीं हैं, या इस अकादमी को नहीं जानते? लिंक खोलें और “यह मैं नहीं हूँ” चुनें — अकादमी को बता दिया जाएगा और कुछ भी साझा नहीं होगा।",
    reason: (p: FamilyInviteEmailProps) =>
      `आपको यह ईमेल इसलिए मिला है क्योंकि ${p.academy.name} ने एक परिवार के लिए यह पता दर्ज किया है।`,
  },
  ur: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} نے آپ کو Academorix پر مدعو کیا ہے`,
    preview: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} کی فیملی ایپ میں شامل ہوں۔ لنک ${p.expiresInDays} دن تک کام کرے گا۔`,
    eyebrow: "خاندان کی دعوت",
    title: (academy: string) => `${academy} میں شامل ہوں`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} نے اس پتے کو والدین یا سرپرست کے طور پر شامل کیا ہے۔`,
    steps: (days: number) => [
      `${days} دن کے اندر لنک کھولیں۔`,
      "تصدیق کے لیے کہ یہ آپ ہی ہیں، ہم اس پتے پر سائن ان کوڈ بھیجتے ہیں۔",
      "شیڈول، ادائیگیاں اور اپ ڈیٹس ایک ہی جگہ دیکھیں۔",
    ],
    cta: "اکیڈمی میں شامل ہوں",
    note: "آپ نہیں ہیں، یا اس اکیڈمی کو نہیں جانتے؟ لنک کھولیں اور “یہ میں نہیں ہوں” منتخب کریں — اکیڈمی کو بتا دیا جائے گا اور کچھ بھی شیئر نہیں ہوگا۔",
    reason: (p: FamilyInviteEmailProps) =>
      `آپ کو یہ ای میل اس لیے ملی ہے کہ ${p.academy.name} نے ایک خاندان کے لیے یہ پتہ درج کیا ہے۔`,
  },
  bn: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} আপনাকে Academorix-এ আমন্ত্রণ জানিয়েছে`,
    preview: (p: FamilyInviteEmailProps) =>
      `${p.academy.name}-এর ফ্যামিলি অ্যাপে যোগ দিন। লিংকটি ${p.expiresInDays} দিন কাজ করবে।`,
    eyebrow: "পরিবারের আমন্ত্রণ",
    title: (academy: string) => `${academy}-এ যোগ দিন`,
    body: (p: FamilyInviteEmailProps) => `${p.academy.name} এই ঠিকানাটিকে অভিভাবক হিসেবে যোগ করেছে।`,
    steps: (days: number) => [
      `${days} দিনের মধ্যে লিংকটি খুলুন।`,
      "এটি আপনিই কিনা নিশ্চিত করতে আমরা এই ঠিকানায় একটি সাইন-ইন কোড পাঠাই।",
      "সময়সূচি, পেমেন্ট ও আপডেট এক জায়গায় দেখুন।",
    ],
    cta: "একাডেমিতে যোগ দিন",
    note: "আপনি নন, বা এই একাডেমিকে চেনেন না? লিংকটি খুলে “এটি আমি নই” বেছে নিন — একাডেমিকে জানানো হবে এবং কিছুই শেয়ার করা হবে না।",
    reason: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} একটি পরিবারের জন্য এই ঠিকানা দিয়েছে বলে আপনি এটি পাচ্ছেন।`,
  },
  ml: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} നിങ്ങളെ Academorix-ലേക്ക് ക്ഷണിച്ചു`,
    preview: (p: FamilyInviteEmailProps) =>
      `${p.academy.name}-ന്റെ ഫാമിലി ആപ്പിൽ ചേരുക. ലിങ്ക് ${p.expiresInDays} ദിവസം പ്രവർത്തിക്കും.`,
    eyebrow: "കുടുംബ ക്ഷണം",
    title: (academy: string) => `${academy}-ൽ ചേരുക`,
    body: (p: FamilyInviteEmailProps) => `${p.academy.name} ഈ വിലാസം ഒരു രക്ഷിതാവായി ചേർത്തു.`,
    steps: (days: number) => [
      `${days} ദിവസത്തിനുള്ളിൽ ലിങ്ക് തുറക്കുക.`,
      "ഇത് നിങ്ങളാണെന്ന് സ്ഥിരീകരിക്കാൻ ഞങ്ങൾ ഈ വിലാസത്തിലേക്ക് ഒരു സൈൻ-ഇൻ കോഡ് അയയ്ക്കും.",
      "ഷെഡ്യൂളുകളും പേയ്മെന്റുകളും അപ്ഡേറ്റുകളും ഒരിടത്ത് കാണുക.",
    ],
    cta: "അക്കാദമിയിൽ ചേരുക",
    note: "നിങ്ങളല്ലേ, അല്ലെങ്കിൽ ഈ അക്കാദമിയെ അറിയില്ലേ? ലിങ്ക് തുറന്ന് “ഇത് ഞാനല്ല” തിരഞ്ഞെടുക്കുക — അക്കാദമിയെ അറിയിക്കും, ഒന്നും പങ്കിടില്ല.",
    reason: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} ഒരു കുടുംബത്തിനായി ഈ വിലാസം നൽകിയതിനാലാണ് നിങ്ങൾക്ക് ഇത് ലഭിക്കുന്നത്.`,
  },
  fil: {
    subject: (p: FamilyInviteEmailProps) => `Inimbitahan ka ng ${p.academy.name} sa Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `Sumali sa family app ng ${p.academy.name}. Gumagana ang link nang ${p.expiresInDays} araw.`,
    eyebrow: "Imbitasyon sa pamilya",
    title: (academy: string) => `Sumali sa ${academy}`,
    body: (p: FamilyInviteEmailProps) =>
      `Idinagdag ng ${p.academy.name} ang address na ito bilang magulang o tagapag-alaga.`,
    steps: (days: number) => [
      `Buksan ang link sa loob ng ${days} araw.`,
      "Magpapadala kami ng sign-in code sa address na ito para makumpirmang ikaw ito.",
      "Makita ang mga iskedyul, bayarin at update sa iisang lugar.",
    ],
    cta: "Sumali sa academy",
    note: "Hindi ikaw, o hindi mo kilala ang academy na ito? Buksan ang link at piliin ang “Hindi ako ito” — sasabihan ang academy at walang ibabahagi.",
    reason: (p: FamilyInviteEmailProps) =>
      `Natanggap mo ito dahil inilagay ng ${p.academy.name} ang address na ito para sa isang pamilya.`,
  },
  fa: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} شما را به Academorix دعوت کرده است`,
    preview: (p: FamilyInviteEmailProps) =>
      `به اپ خانواده ${p.academy.name} بپیوندید. پیوند تا ${p.expiresInDays} روز کار می‌کند.`,
    eyebrow: "دعوت خانواده",
    title: (academy: string) => `به ${academy} بپیوندید`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} این نشانی را به‌عنوان والد یا سرپرست افزوده است.`,
    steps: (days: number) => [
      `ظرف ${days} روز پیوند را باز کنید.`,
      "برای اطمینان از اینکه خودتان هستید، یک کد ورود به این نشانی می‌فرستیم.",
      "برنامه‌ها، پرداخت‌ها و اخبار را یک‌جا ببینید.",
    ],
    cta: "پیوستن به آکادمی",
    note: "شما نیستید یا این آکادمی را نمی‌شناسید؟ پیوند را باز کنید و «این من نیستم» را انتخاب کنید — به آکادمی اطلاع داده می‌شود و چیزی به اشتراک گذاشته نمی‌شود.",
    reason: (p: FamilyInviteEmailProps) =>
      `این ایمیل را دریافت کرده‌اید چون ${p.academy.name} این نشانی را برای یک خانواده وارد کرده است.`,
  },
  "zh-Hans": {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} 邀请你加入 Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `加入 ${p.academy.name} 的家庭应用。链接在 ${p.expiresInDays} 天内有效。`,
    eyebrow: "家庭邀请",
    title: (academy: string) => `加入 ${academy}`,
    body: (p: FamilyInviteEmailProps) => `${p.academy.name} 已将此地址添加为家长或监护人。`,
    steps: (days: number) => [
      `请在 ${days} 天内打开链接。`,
      "我们会向此地址发送登录码，以确认是你本人。",
      "在一个地方查看日程、付款和动态。",
    ],
    cta: "加入学院",
    note: "不是你，或不认识这所学院？打开链接并选择“这不是我”——学院会收到通知，不会共享任何信息。",
    reason: (p: FamilyInviteEmailProps) =>
      `你收到这封邮件，是因为 ${p.academy.name} 为一个家庭填写了此地址。`,
  },
  fr: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} vous invite sur Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `Rejoignez l’app famille de ${p.academy.name}. Le lien est valable ${p.expiresInDays} jours.`,
    eyebrow: "Invitation famille",
    title: (academy: string) => `Rejoindre ${academy}`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} a ajouté cette adresse en tant que parent ou tuteur.`,
    steps: (days: number) => [
      `Ouvrez le lien dans les ${days} jours.`,
      "Nous envoyons un code de connexion à cette adresse pour confirmer que c’est bien vous.",
      "Retrouvez plannings, paiements et actualités au même endroit.",
    ],
    cta: "Rejoindre l’académie",
    note: "Ce n’est pas vous, ou vous ne connaissez pas cette académie ? Ouvrez le lien et choisissez « Ce n’est pas moi » : l’académie est prévenue et rien n’est partagé.",
    reason: (p: FamilyInviteEmailProps) =>
      `Vous recevez cet e-mail parce que ${p.academy.name} a saisi cette adresse pour une famille.`,
  },
  es: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} te ha invitado a Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `Únete a la app para familias de ${p.academy.name}. El enlace funciona durante ${p.expiresInDays} días.`,
    eyebrow: "Invitación familiar",
    title: (academy: string) => `Únete a ${academy}`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} añadió esta dirección como madre, padre o tutor.`,
    steps: (days: number) => [
      `Abre el enlace en un plazo de ${days} días.`,
      "Enviamos un código de inicio de sesión a esta dirección para confirmar que eres tú.",
      "Consulta horarios, pagos y novedades en un solo lugar.",
    ],
    cta: "Unirme a la academia",
    note: "¿No eres tú o no conoces esta academia? Abre el enlace y elige «No soy yo»: avisaremos a la academia y no se compartirá nada.",
    reason: (p: FamilyInviteEmailProps) =>
      `Recibes este correo porque ${p.academy.name} introdujo esta dirección para una familia.`,
  },
  "pt-BR": {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} convidou você para o Academorix`,
    preview: (p: FamilyInviteEmailProps) =>
      `Participe do app da família de ${p.academy.name}. O link funciona por ${p.expiresInDays} dias.`,
    eyebrow: "Convite para a família",
    title: (academy: string) => `Participe de ${academy}`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} adicionou este endereço como responsável.`,
    steps: (days: number) => [
      `Abra o link em até ${days} dias.`,
      "Enviamos um código de acesso a este endereço para confirmar que é você.",
      "Veja horários, pagamentos e novidades em um só lugar.",
    ],
    cta: "Entrar na academia",
    note: "Não é você, ou não conhece esta academia? Abra o link e escolha “Não sou eu” — a academia é avisada e nada é compartilhado.",
    reason: (p: FamilyInviteEmailProps) =>
      `Você está recebendo este e-mail porque ${p.academy.name} informou este endereço para uma família.`,
  },
  de: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} hat Sie zu Academorix eingeladen`,
    preview: (p: FamilyInviteEmailProps) =>
      `Treten Sie der Familien-App von ${p.academy.name} bei. Der Link gilt ${p.expiresInDays} Tage.`,
    eyebrow: "Einladung für Familien",
    title: (academy: string) => `${academy} beitreten`,
    body: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} hat diese Adresse als Elternteil oder erziehungsberechtigte Person hinzugefügt.`,
    steps: (days: number) => [
      `Öffnen Sie den Link innerhalb von ${days} Tagen.`,
      "Wir senden einen Anmeldecode an diese Adresse, um zu bestätigen, dass Sie es sind.",
      "Termine, Zahlungen und Neuigkeiten an einem Ort.",
    ],
    cta: "Der Akademie beitreten",
    note: "Nicht Sie, oder Sie kennen diese Akademie nicht? Öffnen Sie den Link und wählen Sie „Das bin ich nicht“ – die Akademie wird informiert und nichts wird geteilt.",
    reason: (p: FamilyInviteEmailProps) =>
      `Sie erhalten diese E-Mail, weil ${p.academy.name} diese Adresse für eine Familie eingetragen hat.`,
  },
  tr: {
    subject: (p: FamilyInviteEmailProps) => `${p.academy.name} sizi Academorix'e davet etti`,
    preview: (p: FamilyInviteEmailProps) =>
      `${p.academy.name} aile uygulamasına katılın. Bağlantı ${p.expiresInDays} gün geçerlidir.`,
    eyebrow: "Aile daveti",
    title: (academy: string) => `${academy} ailesine katılın`,
    body: (p: FamilyInviteEmailProps) => `${p.academy.name} bu adresi veli olarak ekledi.`,
    steps: (days: number) => [
      `Bağlantıyı ${days} gün içinde açın.`,
      "Siz olduğunuzu doğrulamak için bu adrese bir giriş kodu göndeririz.",
      "Programları, ödemeleri ve güncellemeleri tek yerde görün.",
    ],
    cta: "Akademiye katıl",
    note: "Siz değil misiniz ya da bu akademiyi tanımıyor musunuz? Bağlantıyı açıp “Bu ben değilim” seçeneğini seçin — akademiye bildirilir ve hiçbir şey paylaşılmaz.",
    reason: (p: FamilyInviteEmailProps) =>
      `Bu e-postayı, ${p.academy.name} bu adresi bir aile için girdiği için alıyorsunuz.`,
  },
});

const selfCopy = bilingual<SelfCopy>({
  en: {
    eyebrow: "Your own login",
    preview: (p) =>
      `Your own login at ${p.academy.name}. The link works for ${p.expiresInDays} days.`,
    body: (p) =>
      `${p.academy.name} invited you to a login of your own. We'll ask your date of birth to confirm it's you.`,
    seeLine: "See your schedule and progress in your own account.",
    reason: (p) => `You're getting this because ${p.academy.name} entered this address for you.`,
  },
  ar: {
    eyebrow: "حسابك الخاص",
    preview: (p) => `حسابك الخاص في ${p.academy.name}. يعمل الرابط لمدة ${p.expiresInDays} أيام.`,
    body: (p) => `دعتك ${p.academy.name} إلى حساب خاص بك. سنسألك عن تاريخ ميلادك للتأكد من أنه أنت.`,
    seeLine: "شاهد مواعيدك وتقدّمك في حسابك الخاص.",
    reason: (p) => `تصلك هذه الرسالة لأن ${p.academy.name} أدخلت هذا العنوان لك.`,
  },
  ru: {
    eyebrow: "Ваш личный вход",
    preview: (p) =>
      `Ваш личный вход в ${p.academy.name}. Ссылка действует ${p.expiresInDays} дней.`,
    body: (p) =>
      `${p.academy.name} приглашает вас создать собственный вход. Мы спросим дату рождения, чтобы убедиться, что это вы.`,
    seeLine: "Смотрите своё расписание и успехи в собственной учётной записи.",
    reason: (p) =>
      `Вы получили это письмо, потому что ${p.academy.name} указала этот адрес для вас.`,
  },
  hi: {
    eyebrow: "आपका अपना लॉगिन",
    preview: (p) =>
      `${p.academy.name} में आपका अपना लॉगिन। लिंक ${p.expiresInDays} दिन तक काम करता है।`,
    body: (p) =>
      `${p.academy.name} ने आपको आपके अपने लॉगिन के लिए आमंत्रित किया है। यह आप ही हैं, यह पक्का करने के लिए हम आपकी जन्मतिथि पूछेंगे।`,
    seeLine: "अपने खाते में अपना शेड्यूल और प्रगति देखें।",
    reason: (p) => `आपको यह इसलिए मिला क्योंकि ${p.academy.name} ने यह पता आपके लिए दर्ज किया।`,
  },
  ur: {
    eyebrow: "آپ کا اپنا لاگ اِن",
    preview: (p) =>
      `${p.academy.name} میں آپ کا اپنا لاگ اِن۔ لنک ${p.expiresInDays} دن تک کام کرتا ہے۔`,
    body: (p) =>
      `${p.academy.name} نے آپ کو آپ کے اپنے لاگ اِن کی دعوت دی ہے۔ یہ آپ ہی ہیں، یہ تصدیق کرنے کے لیے ہم آپ کی تاریخِ پیدائش پوچھیں گے۔`,
    seeLine: "اپنے اکاؤنٹ میں اپنا شیڈول اور پیش رفت دیکھیں۔",
    reason: (p) => `آپ کو یہ اس لیے ملا کیونکہ ${p.academy.name} نے یہ پتہ آپ کے لیے درج کیا۔`,
  },
  bn: {
    eyebrow: "আপনার নিজের লগইন",
    preview: (p) => `${p.academy.name}-এ আপনার নিজের লগইন। লিংকটি ${p.expiresInDays} দিন কাজ করবে।`,
    body: (p) =>
      `${p.academy.name} আপনাকে আপনার নিজের লগইনের জন্য আমন্ত্রণ জানিয়েছে। এটি আপনিই কিনা নিশ্চিত করতে আমরা আপনার জন্মতারিখ জিজ্ঞেস করব।`,
    seeLine: "নিজের অ্যাকাউন্টে আপনার সময়সূচি ও অগ্রগতি দেখুন।",
    reason: (p) => `আপনি এটি পাচ্ছেন কারণ ${p.academy.name} এই ঠিকানাটি আপনার জন্য দিয়েছে।`,
  },
  ml: {
    eyebrow: "നിങ്ങളുടെ സ്വന്തം ലോഗിൻ",
    preview: (p) =>
      `${p.academy.name}-ൽ നിങ്ങളുടെ സ്വന്തം ലോഗിൻ. ലിങ്ക് ${p.expiresInDays} ദിവസം പ്രവർത്തിക്കും.`,
    body: (p) =>
      `${p.academy.name} നിങ്ങളെ സ്വന്തം ലോഗിനിലേക്ക് ക്ഷണിച്ചു. ഇത് നിങ്ങളാണെന്ന് ഉറപ്പാക്കാൻ ഞങ്ങൾ ജനനത്തീയതി ചോദിക്കും.`,
    seeLine: "നിങ്ങളുടെ അക്കൗണ്ടിൽ ഷെഡ്യൂളും പുരോഗതിയും കാണുക.",
    reason: (p) => `${p.academy.name} ഈ വിലാസം നിങ്ങൾക്കായി നൽകിയതിനാലാണ് ഇത് ലഭിച്ചത്.`,
  },
  fil: {
    eyebrow: "Sarili mong login",
    preview: (p) =>
      `Sarili mong login sa ${p.academy.name}. Gumagana ang link nang ${p.expiresInDays} araw.`,
    body: (p) =>
      `Inimbitahan ka ng ${p.academy.name} sa sarili mong login. Itatanong namin ang petsa ng kapanganakan mo para matiyak na ikaw ito.`,
    seeLine: "Tingnan ang iskedyul at progreso mo sa sarili mong account.",
    reason: (p) =>
      `Natanggap mo ito dahil inilagay ng ${p.academy.name} ang address na ito para sa iyo.`,
  },
  fa: {
    eyebrow: "ورود شخصی شما",
    preview: (p) => `ورود شخصی شما در ${p.academy.name}. پیوند ${p.expiresInDays} روز معتبر است.`,
    body: (p) =>
      `${p.academy.name} شما را به ورود شخصی خودتان دعوت کرده است. برای اطمینان از اینکه خودتان هستید، تاریخ تولدتان را می‌پرسیم.`,
    seeLine: "برنامه و پیشرفت خود را در حساب شخصی‌تان ببینید.",
    reason: (p) =>
      `این پیام را دریافت کرده‌اید چون ${p.academy.name} این نشانی را برای شما وارد کرده است.`,
  },
  "zh-Hans": {
    eyebrow: "你自己的登录",
    preview: (p) => `你在 ${p.academy.name} 的专属登录。链接 ${p.expiresInDays} 天内有效。`,
    body: (p) => `${p.academy.name} 邀请你使用自己的登录。我们会询问你的出生日期以确认是你本人。`,
    seeLine: "在你自己的账户中查看日程和进步。",
    reason: (p) => `你收到这封邮件，是因为 ${p.academy.name} 为你填写了这个地址。`,
  },
  fr: {
    eyebrow: "Votre propre accès",
    preview: (p) =>
      `Votre propre accès chez ${p.academy.name}. Le lien est valable ${p.expiresInDays} jours.`,
    body: (p) =>
      `${p.academy.name} vous invite à créer votre propre accès. Nous vous demanderons votre date de naissance pour confirmer que c'est bien vous.`,
    seeLine: "Consultez votre planning et vos progrès dans votre propre compte.",
    reason: (p) =>
      `Vous recevez ce message parce que ${p.academy.name} a saisi cette adresse pour vous.`,
  },
  es: {
    eyebrow: "Tu propio acceso",
    preview: (p) =>
      `Tu propio acceso en ${p.academy.name}. El enlace funciona durante ${p.expiresInDays} días.`,
    body: (p) =>
      `${p.academy.name} te invitó a tener tu propio acceso. Te pediremos tu fecha de nacimiento para confirmar que eres tú.`,
    seeLine: "Consulta tu horario y tu progreso en tu propia cuenta.",
    reason: (p) =>
      `Recibes este mensaje porque ${p.academy.name} introdujo esta dirección para ti.`,
  },
  "pt-BR": {
    eyebrow: "Seu próprio acesso",
    preview: (p) =>
      `Seu próprio acesso na ${p.academy.name}. O link funciona por ${p.expiresInDays} dias.`,
    body: (p) =>
      `A ${p.academy.name} convidou você para ter seu próprio acesso. Vamos pedir sua data de nascimento para confirmar que é você.`,
    seeLine: "Veja sua agenda e sua evolução na sua própria conta.",
    reason: (p) =>
      `Você está recebendo isto porque a ${p.academy.name} informou este endereço para você.`,
  },
  de: {
    eyebrow: "Dein eigener Zugang",
    preview: (p) =>
      `Dein eigener Zugang bei ${p.academy.name}. Der Link gilt ${p.expiresInDays} Tage.`,
    body: (p) =>
      `${p.academy.name} hat dich zu einem eigenen Zugang eingeladen. Wir fragen nach deinem Geburtsdatum, um sicherzugehen, dass du es bist.`,
    seeLine: "Sieh deinen Trainingsplan und deine Fortschritte im eigenen Konto.",
    reason: (p) =>
      `Du erhältst diese E-Mail, weil ${p.academy.name} diese Adresse für dich eingetragen hat.`,
  },
  tr: {
    eyebrow: "Kendi girişiniz",
    preview: (p) =>
      `${p.academy.name} içindeki kendi girişiniz. Bağlantı ${p.expiresInDays} gün geçerlidir.`,
    body: (p) =>
      `${p.academy.name} sizi kendi girişinizi kullanmaya davet etti. Siz olduğunuzu doğrulamak için doğum tarihinizi soracağız.`,
    seeLine: "Programınızı ve gelişiminizi kendi hesabınızda görün.",
    reason: (p) => `Bu e-postayı, ${p.academy.name} bu adresi sizin için girdiği için alıyorsunuz.`,
  },
});

export const subject = (p: FamilyInviteEmailProps) => copy(p.locale).subject(p);

export default function FamilyInviteEmail(p: FamilyInviteEmailProps) {
  const t = copy(p.locale);
  const own = p.forAthlete === true ? selfCopy(p.locale) : null;
  const preview = own ? own.preview(p) : t.preview(p);
  const steps = t.steps(p.expiresInDays);
  return (
    <Layout
      academy={p.academy}
      preview={preview}
      locale={p.locale}
      mandatoryReason={own ? own.reason(p) : t.reason(p)}
      eyebrow={{ label: own ? own.eyebrow : t.eyebrow, tone: "neutral" }}
      markup={emailMarkup(preview, { type: "ViewAction", name: t.cta, url: p.joinUrl })}
    >
      <Title>{t.title(p.academy.name)}</Title>
      <Paragraph>{own ? own.body(p) : t.body(p)}</Paragraph>
      <Cta href={p.joinUrl}>{t.cta}</Cta>
      <LinkFallback locale={p.locale} href={p.joinUrl} />
      <Steps items={own ? [...steps.slice(0, 2), own.seeLine] : steps} />
      <Note>{t.note}</Note>
    </Layout>
  );
}

FamilyInviteEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  joinUrl: "https://academorix.com/join/preview",
  expiresInDays: 7,
} satisfies FamilyInviteEmailProps;
