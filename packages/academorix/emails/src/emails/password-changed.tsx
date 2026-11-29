import { Layout } from "../components/layout";
import { Cta, Facts, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";
import { personName } from "../core/names";

/**
 * Security alert: the account's password was changed (a reset link was used, or the member
 * changed it while signed in). Always sent; never carries the password or the reset link.
 */
export interface PasswordChangedEmailProps {
  firstName?: string | null;
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  at: string;
  /** Console → My security. */
  reviewUrl: string;
  /** Console "Forgot password?" — the way back in if it wasn't them. */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: "Your Academorix password was changed",
    preview: "The password on your account was changed just now.",
    eyebrow: "Security",
    title: "Your password was changed",
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: "The password on your Academorix account was changed and your other sessions were signed out. If this was you, there's nothing to do.",
    when: "When",
    cta: "Review your security settings",
    notYou: "Not you?",
    reset: "Reset your password now",
    notYouRest: "and tell your academy's administrator.",
    reason: "Security alerts are always sent so you know when your account is used.",
  },
  ar: {
    subject: "تم تغيير كلمة مرور Academorix",
    preview: "تم تغيير كلمة المرور على حسابك للتو.",
    eyebrow: "الأمان",
    title: "تم تغيير كلمة المرور",
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: "تم تغيير كلمة المرور على حسابك في Academorix وتسجيل الخروج من جلساتك الأخرى. إن كنت أنت، فلا داعي لأي إجراء.",
    when: "الوقت",
    cta: "مراجعة إعدادات الأمان",
    notYou: "لست أنت؟",
    reset: "أعد تعيين كلمة المرور الآن",
    notYouRest: "وأبلغ مسؤول الأكاديمية.",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يُستخدم حسابك.",
  },
  ru: {
    subject: "Пароль Academorix изменён",
    preview: "Пароль вашей учётной записи только что изменён.",
    eyebrow: "Безопасность",
    title: "Ваш пароль изменён",
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: "Пароль вашей учётной записи Academorix изменён, другие сеансы завершены. Если это были вы, ничего делать не нужно.",
    when: "Время",
    cta: "Проверить настройки безопасности",
    notYou: "Это были не вы?",
    reset: "Сбросьте пароль сейчас",
    notYouRest: "и сообщите администратору академии.",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда используется ваша учётная запись.",
  },
  hi: {
    subject: "आपका Academorix पासवर्ड बदल दिया गया",
    preview: "आपके खाते का पासवर्ड अभी-अभी बदला गया।",
    eyebrow: "सुरक्षा",
    title: "आपका पासवर्ड बदल दिया गया",
    greeting: (n: string | null | undefined) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    body: "आपके Academorix खाते का पासवर्ड बदल दिया गया है और आपके दूसरे सत्रों से साइन आउट कर दिया गया है। अगर यह आप थे, तो कुछ करने की ज़रूरत नहीं है।",
    when: "कब",
    cta: "अपनी सुरक्षा सेटिंग्स देखें",
    notYou: "आप नहीं थे?",
    reset: "अभी अपना पासवर्ड रीसेट करें",
    notYouRest: "और अपनी अकादमी के एडमिनिस्ट्रेटर को बताएँ।",
    reason: "सुरक्षा अलर्ट हमेशा भेजे जाते हैं ताकि आपको पता रहे कि आपका खाता कब इस्तेमाल हुआ।",
  },
  ur: {
    subject: "آپ کا Academorix پاس ورڈ تبدیل کر دیا گیا",
    preview: "آپ کے اکاؤنٹ کا پاس ورڈ ابھی ابھی تبدیل ہوا۔",
    eyebrow: "سیکیورٹی",
    title: "آپ کا پاس ورڈ تبدیل کر دیا گیا",
    greeting: (n: string | null | undefined) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    body: "آپ کے Academorix اکاؤنٹ کا پاس ورڈ تبدیل کر دیا گیا ہے اور آپ کے دوسرے سیشنز سے سائن آؤٹ کر دیا گیا ہے۔ اگر یہ آپ تھے تو کچھ کرنے کی ضرورت نہیں۔",
    when: "کب",
    cta: "اپنی سیکیورٹی ترتیبات دیکھیں",
    notYou: "یہ آپ نہیں تھے؟",
    reset: "ابھی اپنا پاس ورڈ ری سیٹ کریں",
    notYouRest: "اور اپنی اکیڈمی کے ایڈمنسٹریٹر کو بتائیں۔",
    reason:
      "سیکیورٹی الرٹس ہمیشہ بھیجے جاتے ہیں تاکہ آپ کو معلوم رہے کہ آپ کا اکاؤنٹ کب استعمال ہوا۔",
  },
  bn: {
    subject: "আপনার Academorix পাসওয়ার্ড বদলানো হয়েছে",
    preview: "আপনার অ্যাকাউন্টের পাসওয়ার্ড এইমাত্র বদলানো হয়েছে।",
    eyebrow: "নিরাপত্তা",
    title: "আপনার পাসওয়ার্ড বদলানো হয়েছে",
    greeting: (n: string | null | undefined) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    body: "আপনার Academorix অ্যাকাউন্টের পাসওয়ার্ড বদলানো হয়েছে এবং আপনার অন্য সেশনগুলো থেকে সাইন আউট করা হয়েছে। এটি আপনি হলে কিছু করার নেই।",
    when: "কখন",
    cta: "আপনার নিরাপত্তা সেটিংস দেখুন",
    notYou: "আপনি নন?",
    reset: "এখনই আপনার পাসওয়ার্ড রিসেট করুন",
    notYouRest: "এবং আপনার একাডেমির অ্যাডমিনিস্ট্রেটরকে জানান।",
    reason: "নিরাপত্তা সতর্কতা সবসময় পাঠানো হয়, যাতে আপনি জানেন কখন আপনার অ্যাকাউন্ট ব্যবহার হয়েছে।",
  },
  ml: {
    subject: "നിങ്ങളുടെ Academorix പാസ്‌വേഡ് മാറ്റി",
    preview: "നിങ്ങളുടെ അക്കൗണ്ടിന്റെ പാസ്‌വേഡ് ഇപ്പോൾ മാറ്റി.",
    eyebrow: "സുരക്ഷ",
    title: "നിങ്ങളുടെ പാസ്‌വേഡ് മാറ്റി",
    greeting: (n: string | null | undefined) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    body: "നിങ്ങളുടെ Academorix അക്കൗണ്ടിന്റെ പാസ്‌വേഡ് മാറ്റി, മറ്റ് സെഷനുകളിൽ നിന്ന് സൈൻ ഔട്ട് ചെയ്തു. ഇത് നിങ്ങളാണെങ്കിൽ, ഒന്നും ചെയ്യേണ്ടതില്ല.",
    when: "എപ്പോൾ",
    cta: "നിങ്ങളുടെ സുരക്ഷാ ക്രമീകരണങ്ങൾ പരിശോധിക്കുക",
    notYou: "നിങ്ങളല്ലേ?",
    reset: "ഇപ്പോൾ തന്നെ പാസ്‌വേഡ് റീസെറ്റ് ചെയ്യുക",
    notYouRest: "തുടർന്ന് നിങ്ങളുടെ അക്കാദമിയുടെ അഡ്മിനിസ്ട്രേറ്ററെ അറിയിക്കുക.",
    reason: "നിങ്ങളുടെ അക്കൗണ്ട് എപ്പോൾ ഉപയോഗിക്കുന്നുവെന്ന് അറിയാൻ സുരക്ഷാ അലേർട്ടുകൾ എപ്പോഴും അയയ്ക്കും.",
  },
  fil: {
    subject: "Napalitan ang iyong Academorix password",
    preview: "Napalitan ngayon lang ang password ng iyong account.",
    eyebrow: "Seguridad",
    title: "Napalitan ang iyong password",
    greeting: (n: string | null | undefined) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    body: "Napalitan ang password ng iyong Academorix account at na-sign out ang iba mo pang session. Kung ikaw ito, wala kang kailangang gawin.",
    when: "Kailan",
    cta: "Suriin ang iyong mga setting sa seguridad",
    notYou: "Hindi ikaw?",
    reset: "I-reset ang iyong password ngayon",
    notYouRest: "at sabihan ang administrator ng iyong academy.",
    reason:
      "Laging ipinapadala ang mga security alert para malaman mo kapag ginamit ang iyong account.",
  },
  fa: {
    subject: "گذرواژه Academorix شما تغییر کرد",
    preview: "گذرواژه حساب شما همین حالا تغییر کرد.",
    eyebrow: "امنیت",
    title: "گذرواژه شما تغییر کرد",
    greeting: (n: string | null | undefined) => (n ? `سلام ${n}،` : "سلام،"),
    body: "گذرواژه حساب Academorix شما تغییر کرد و نشست‌های دیگرتان بسته شد. اگر خودتان بودید، لازم نیست کاری بکنید.",
    when: "زمان",
    cta: "بررسی تنظیمات امنیتی",
    notYou: "شما نبودید؟",
    reset: "همین حالا گذرواژه را بازنشانی کنید",
    notYouRest: "و به مدیر آکادمی خود اطلاع دهید.",
    reason: "هشدارهای امنیتی همیشه ارسال می‌شوند تا بدانید چه زمانی از حسابتان استفاده شده است.",
  },
  "zh-Hans": {
    subject: "你的 Academorix 密码已修改",
    preview: "你账户的密码刚刚被修改。",
    eyebrow: "安全",
    title: "你的密码已修改",
    greeting: (n: string | null | undefined) => (n ? `${n}，你好：` : "你好："),
    body: "你的 Academorix 账户密码已修改，其他会话已退出登录。如果是你本人操作，则无需任何处理。",
    when: "时间",
    cta: "查看你的安全设置",
    notYou: "不是你本人？",
    reset: "立即重置密码",
    notYouRest: "并告知你所在学院的管理员。",
    reason: "安全提醒始终会发送，让你知道账户何时被使用。",
  },
  fr: {
    subject: "Votre mot de passe Academorix a été modifié",
    preview: "Le mot de passe de votre compte vient d’être modifié.",
    eyebrow: "Sécurité",
    title: "Votre mot de passe a été modifié",
    greeting: (n: string | null | undefined) => (n ? `Bonjour ${n},` : "Bonjour,"),
    body: "Le mot de passe de votre compte Academorix a été modifié et vos autres sessions ont été déconnectées. Si c’était vous, vous n’avez rien à faire.",
    when: "Quand",
    cta: "Vérifier vos paramètres de sécurité",
    notYou: "Ce n’était pas vous ?",
    reset: "Réinitialisez votre mot de passe maintenant",
    notYouRest: "et prévenez l’administrateur de votre académie.",
    reason:
      "Les alertes de sécurité sont toujours envoyées pour que vous sachiez quand votre compte est utilisé.",
  },
  es: {
    subject: "Se cambió tu contraseña de Academorix",
    preview: "La contraseña de tu cuenta se acaba de cambiar.",
    eyebrow: "Seguridad",
    title: "Se cambió tu contraseña",
    greeting: (n: string | null | undefined) => (n ? `Hola, ${n}:` : "Hola:"),
    body: "La contraseña de tu cuenta de Academorix se cambió y se cerraron tus otras sesiones. Si fuiste tú, no tienes que hacer nada.",
    when: "Cuándo",
    cta: "Revisar tu configuración de seguridad",
    notYou: "¿No fuiste tú?",
    reset: "Restablece tu contraseña ahora",
    notYouRest: "y avisa al administrador de tu academia.",
    reason: "Las alertas de seguridad se envían siempre para que sepas cuándo se usa tu cuenta.",
  },
  "pt-BR": {
    subject: "Sua senha do Academorix foi alterada",
    preview: "A senha da sua conta acabou de ser alterada.",
    eyebrow: "Segurança",
    title: "Sua senha foi alterada",
    greeting: (n: string | null | undefined) => (n ? `Olá, ${n},` : "Olá,"),
    body: "A senha da sua conta do Academorix foi alterada e suas outras sessões foram encerradas. Se foi você, não precisa fazer nada.",
    when: "Quando",
    cta: "Revisar suas configurações de segurança",
    notYou: "Não foi você?",
    reset: "Redefina sua senha agora",
    notYouRest: "e avise o administrador da sua academia.",
    reason: "Alertas de segurança são sempre enviados para você saber quando sua conta é usada.",
  },
  de: {
    subject: "Ihr Academorix-Passwort wurde geändert",
    preview: "Das Passwort Ihres Kontos wurde gerade geändert.",
    eyebrow: "Sicherheit",
    title: "Ihr Passwort wurde geändert",
    greeting: (n: string | null | undefined) => (n ? `Hallo ${n},` : "Hallo,"),
    body: "Das Passwort Ihres Academorix-Kontos wurde geändert und Ihre anderen Sitzungen wurden abgemeldet. Wenn Sie das waren, müssen Sie nichts tun.",
    when: "Wann",
    cta: "Sicherheitseinstellungen prüfen",
    notYou: "Nicht Sie?",
    reset: "Setzen Sie Ihr Passwort jetzt zurück",
    notYouRest: "und informieren Sie die Administration Ihrer Akademie.",
    reason:
      "Sicherheitshinweise werden immer gesendet, damit Sie wissen, wann Ihr Konto verwendet wird.",
  },
  tr: {
    subject: "Academorix parolanız değiştirildi",
    preview: "Hesabınızın parolası az önce değiştirildi.",
    eyebrow: "Güvenlik",
    title: "Parolanız değiştirildi",
    greeting: (n: string | null | undefined) => (n ? `Merhaba ${n},` : "Merhaba,"),
    body: "Academorix hesabınızın parolası değiştirildi ve diğer oturumlarınız kapatıldı. Bu sizseniz yapmanız gereken bir şey yok.",
    when: "Ne zaman",
    cta: "Güvenlik ayarlarınızı inceleyin",
    notYou: "Siz değil miydiniz?",
    reset: "Parolanızı hemen sıfırlayın",
    notYouRest: "ve akademinizin yöneticisine haber verin.",
    reason:
      "Hesabınızın ne zaman kullanıldığını bilmeniz için güvenlik uyarıları her zaman gönderilir.",
  },
});

export const subject = (p: PasswordChangedEmailProps) => copy(p.locale).subject;

export default function PasswordChangedEmail(p: PasswordChangedEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body}</Paragraph>
      <Facts locale={p.locale} rows={[[t.when, p.at]]} />
      <Cta href={p.reviewUrl}>{t.cta}</Cta>
      <Note>
        {t.notYou} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink> {t.notYouRest}
      </Note>
    </Layout>
  );
}

PasswordChangedEmail.PreviewProps = {
  firstName: "Reem",
  at: "3 Oct 2026, 09:14 UTC",
  reviewUrl: "https://console.academorix.com/me/security",
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies PasswordChangedEmailProps;
