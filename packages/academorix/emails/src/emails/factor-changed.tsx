import { Layout } from "../components/layout";
import { Cta, Facts, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";
import { personName } from "../core/names";

/**
 * Security alert: a second factor or passkey was added or removed. For backup_codes,
 * both added and removed read as "regenerated".
 */
export interface FactorChangedEmailProps {
  firstName?: string | null;
  change: "added" | "removed";
  factor: "totp" | "passkey" | "backup_codes";
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"). */
  at: string;
  /** Console → Settings → Security (2FA). */
  reviewUrl: string;
  /** Console "Forgot password?". */
  resetUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp" ? "authenticator app" : factor === "passkey" ? "passkey" : "backup codes";
      const action =
        factor === "backup_codes"
          ? "regenerated"
          : change === "added"
            ? "added to"
            : "removed from";
      return factor === "backup_codes"
        ? `Backup codes were ${action} your account`
        : `A ${factorLabel} was ${action} your account`;
    },
    preview: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp" ? "authenticator app" : factor === "passkey" ? "passkey" : "backup codes";
      const action =
        factor === "backup_codes" ? "regenerated" : change === "added" ? "added" : "removed";
      return `A ${factorLabel} was ${action} just now.`;
    },
    eyebrow: "Security",
    title: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp" ? "authenticator app" : factor === "passkey" ? "passkey" : "backup codes";
      const action =
        factor === "backup_codes"
          ? "regenerated"
          : change === "added"
            ? "added to"
            : "removed from";
      return factor === "backup_codes"
        ? `Backup codes were ${action} your account`
        : `A ${factorLabel} was ${action} your account`;
    },
    greeting: (n: string | null | undefined) => (n ? `Hi ${n},` : "Hi,"),
    body: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp" ? "authenticator app" : factor === "passkey" ? "passkey" : "backup codes";
      const action =
        factor === "backup_codes" ? "regenerated" : change === "added" ? "added" : "removed";
      return `A ${factorLabel} was ${action} on your Academorix account just now. If this was you, there's nothing to do.`;
    },
    factor: "Factor",
    when: "When",
    cta: "Review your security settings",
    notYou: "Not you?",
    reset: "Reset your password",
    notYouRest: "and sign out the sessions you don't recognise.",
    reason: "Security alerts are always sent so you know when your account is used.",
  },
  ar: {
    subject: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "تطبيق مصادقة"
          : factor === "passkey"
            ? "مفتاح مرور"
            : "رموز النسخ الاحتياطي";
      const action =
        factor === "backup_codes" ? "أُعيد إنشاء" : change === "added" ? "أُضيف إلى" : "أُزيل من";
      return factor === "backup_codes"
        ? `أُعيد إنشاء رموز النسخ الاحتياطي في حسابك`
        : `أُضيف ${factorLabel} ${action} حسابك`;
    },
    preview: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "تطبيق مصادقة"
          : factor === "passkey"
            ? "مفتاح مرور"
            : "رموز النسخ الاحتياطي";
      return `أُضيف ${factorLabel} أو أُزيل للتو.`;
    },
    eyebrow: "الأمان",
    title: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "تطبيق مصادقة"
          : factor === "passkey"
            ? "مفتاح مرور"
            : "رموز النسخ الاحتياطي";
      const action =
        factor === "backup_codes" ? "أُعيد إنشاء" : change === "added" ? "أُضيف إلى" : "أُزيل من";
      return factor === "backup_codes"
        ? `أُعيد إنشاء رموز النسخ الاحتياطي في حسابك`
        : `أُضيف ${factorLabel} ${action} حسابك`;
    },
    greeting: (n: string | null | undefined) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    body: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "تطبيق مصادقة"
          : factor === "passkey"
            ? "مفتاح مرور"
            : "رموز النسخ الاحتياطي";
      return `أُضيف ${factorLabel} أو أُزيل للتو على حسابك في Academorix. إن كنت أنت، فلا داعي لأي إجراء.`;
    },
    factor: "العامل",
    when: "الوقت",
    cta: "مراجعة إعدادات الأمان",
    notYou: "لست أنت؟",
    reset: "أعد تعيين كلمة المرور",
    notYouRest: "وسجّل الخروج من الجلسات التي لا تعرفها.",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يُستخدم حسابك.",
  },
  ru: {
    subject: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "приложение-аутентификатор"
          : factor === "passkey"
            ? "ключ прохода"
            : "резервные коды";
      const action =
        factor === "backup_codes" ? "обновлены" : change === "added" ? "добавлен в" : "удалён из";
      return factor === "backup_codes"
        ? `Резервные коды ${action} вашей учётной записи`
        : `${factorLabel} был ${action} вашей учётной записи`;
    },
    preview: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "приложение-аутентификатор"
          : factor === "passkey"
            ? "ключ прохода"
            : "резервные коды";
      const action =
        factor === "backup_codes" ? "обновлены" : change === "added" ? "добавлен" : "удалён";
      return `${factorLabel} был ${action} только что.`;
    },
    eyebrow: "Безопасность",
    title: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "приложение-аутентификатор"
          : factor === "passkey"
            ? "ключ прохода"
            : "резервные коды";
      const action =
        factor === "backup_codes" ? "обновлены" : change === "added" ? "добавлен в" : "удалён из";
      return factor === "backup_codes"
        ? `Резервные коды ${action} вашу учётную запись`
        : `${factorLabel} был ${action} вашу учётную запись`;
    },
    greeting: (n: string | null | undefined) => (n ? `Привет, ${n}!` : "Привет!"),
    body: (change: "added" | "removed", factor: "totp" | "passkey" | "backup_codes") => {
      const factorLabel =
        factor === "totp"
          ? "приложение-аутентификатор"
          : factor === "passkey"
            ? "ключ прохода"
            : "резервные коды";
      const action =
        factor === "backup_codes" ? "обновлены" : change === "added" ? "добавлен" : "удалён";
      return `${factorLabel} был ${action} в вашей учётной записи Academorix только что. Если это были вы, ничего делать не нужно.`;
    },
    factor: "Фактор",
    when: "Время",
    cta: "Проверить настройки безопасности",
    notYou: "Это были не вы?",
    reset: "Сбросить пароль",
    notYouRest: "и выйдите из сеансов, которые не узнаёте.",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда используется ваша учётная запись.",
  },
  hi: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "ऑथेंटिकेटर ऐप" : "पासकी");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "आपके खाते के बैकअप कोड फिर से बनाए गए"
        : c === "added"
          ? `आपके खाते में ${label(f)} ${f === "totp" ? "जोड़ा गया" : "जोड़ी गई"}`
          : `आपके खाते से ${label(f)} ${f === "totp" ? "हटाया गया" : "हटाई गई"}`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} — अभी-अभी।`,
      eyebrow: "सुरक्षा",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
      body: (c: C, f: F) => `${line(c, f)} — अभी-अभी। अगर यह आपने किया था, तो कुछ करने की ज़रूरत नहीं है।`,
      factor: "सुरक्षा तरीका",
      when: "कब",
      cta: "अपनी सुरक्षा सेटिंग्स देखें",
      notYou: "आप नहीं थे?",
      reset: "अपना पासवर्ड रीसेट करें",
      notYouRest: "और उन सत्रों से साइन आउट करें जिन्हें आप नहीं पहचानते।",
      reason: "सुरक्षा अलर्ट हमेशा भेजे जाते हैं ताकि आपको पता रहे कि आपका खाता कब इस्तेमाल हुआ।",
    };
  })(),
  ur: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "آتھنٹیکیٹر ایپ" : "پاس کی");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "آپ کے اکاؤنٹ کے بیک اپ کوڈ دوبارہ بنائے گئے"
        : c === "added"
          ? `آپ کے اکاؤنٹ میں ${label(f)} شامل کی گئی`
          : `آپ کے اکاؤنٹ سے ${label(f)} ہٹا دی گئی`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} — ابھی ابھی۔`,
      eyebrow: "سیکیورٹی",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
      body: (c: C, f: F) =>
        `${line(c, f)} — ابھی ابھی۔ اگر یہ آپ نے کیا تھا تو کچھ کرنے کی ضرورت نہیں۔`,
      factor: "تصدیق کا طریقہ",
      when: "کب",
      cta: "اپنی سیکیورٹی ترتیبات دیکھیں",
      notYou: "یہ آپ نہیں تھے؟",
      reset: "اپنا پاس ورڈ ری سیٹ کریں",
      notYouRest: "اور ان سیشنز سے سائن آؤٹ کریں جنہیں آپ نہیں پہچانتے۔",
      reason:
        "سیکیورٹی الرٹس ہمیشہ بھیجے جاتے ہیں تاکہ آپ کو معلوم رہے کہ آپ کا اکاؤنٹ کب استعمال ہوا۔",
    };
  })(),
  bn: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "অথেনটিকেটর অ্যাপ" : "পাসকি");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "আপনার অ্যাকাউন্টের ব্যাকআপ কোড নতুন করে তৈরি করা হয়েছে"
        : c === "added"
          ? `আপনার অ্যাকাউন্টে একটি ${label(f)} যোগ করা হয়েছে`
          : `আপনার অ্যাকাউন্ট থেকে একটি ${label(f)} সরানো হয়েছে`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} — এইমাত্র।`,
      eyebrow: "নিরাপত্তা",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
      body: (c: C, f: F) => `${line(c, f)} — এইমাত্র। এটি আপনি করে থাকলে কিছু করার নেই।`,
      factor: "যাচাইয়ের পদ্ধতি",
      when: "কখন",
      cta: "আপনার নিরাপত্তা সেটিংস দেখুন",
      notYou: "আপনি নন?",
      reset: "আপনার পাসওয়ার্ড রিসেট করুন",
      notYouRest: "এবং যেসব সেশন আপনি চেনেন না সেগুলো থেকে সাইন আউট করুন।",
      reason: "নিরাপত্তা সতর্কতা সবসময় পাঠানো হয়, যাতে আপনি জানেন কখন আপনার অ্যাকাউন্ট ব্যবহার হয়েছে।",
    };
  })(),
  ml: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "ഓതന്റിക്കേറ്റർ ആപ്പ്" : "പാസ്‌കീ");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "നിങ്ങളുടെ അക്കൗണ്ടിന്റെ ബാക്കപ്പ് കോഡുകൾ പുതുതായി സൃഷ്ടിച്ചു"
        : c === "added"
          ? `നിങ്ങളുടെ അക്കൗണ്ടിൽ ഒരു ${label(f)} ചേർത്തു`
          : `നിങ്ങളുടെ അക്കൗണ്ടിൽ നിന്ന് ഒരു ${label(f)} നീക്കം ചെയ്തു`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} — ഇപ്പോൾ.`,
      eyebrow: "സുരക്ഷ",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
      body: (c: C, f: F) => `${line(c, f)} — ഇപ്പോൾ. ഇത് നിങ്ങളാണ് ചെയ്തതെങ്കിൽ, ഒന്നും ചെയ്യേണ്ടതില്ല.`,
      factor: "സ്ഥിരീകരണ രീതി",
      when: "എപ്പോൾ",
      cta: "നിങ്ങളുടെ സുരക്ഷാ ക്രമീകരണങ്ങൾ പരിശോധിക്കുക",
      notYou: "നിങ്ങളല്ലേ?",
      reset: "നിങ്ങളുടെ പാസ്‌വേഡ് റീസെറ്റ് ചെയ്യുക",
      notYouRest: "തുടർന്ന് തിരിച്ചറിയാത്ത സെഷനുകളിൽ നിന്ന് സൈൻ ഔട്ട് ചെയ്യുക.",
      reason: "നിങ്ങളുടെ അക്കൗണ്ട് എപ്പോൾ ഉപയോഗിക്കുന്നുവെന്ന് അറിയാൻ സുരക്ഷാ അലേർട്ടുകൾ എപ്പോഴും അയയ്ക്കും.",
    };
  })(),
  fil: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "authenticator app" : "passkey");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "Ginawang muli ang mga backup code ng iyong account"
        : c === "added"
          ? `May idinagdag na ${label(f)} sa iyong account`
          : `May inalis na ${label(f)} sa iyong account`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} ngayon lang.`,
      eyebrow: "Seguridad",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
      body: (c: C, f: F) => `${line(c, f)} ngayon lang. Kung ikaw ito, wala kang kailangang gawin.`,
      factor: "Paraan ng pag-verify",
      when: "Kailan",
      cta: "Suriin ang iyong mga setting sa seguridad",
      notYou: "Hindi ikaw?",
      reset: "I-reset ang iyong password",
      notYouRest: "at i-sign out ang mga session na hindi mo kilala.",
      reason:
        "Laging ipinapadala ang mga security alert para malaman mo kapag ginamit ang iyong account.",
    };
  })(),
  fa: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "برنامه احراز هویت" : "کلید عبور");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "کدهای پشتیبان حساب شما دوباره ساخته شد"
        : c === "added"
          ? `یک ${label(f)} به حساب شما افزوده شد`
          : `یک ${label(f)} از حساب شما حذف شد`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} — همین حالا.`,
      eyebrow: "امنیت",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `سلام ${n}،` : "سلام،"),
      body: (c: C, f: F) =>
        `${line(c, f)} — همین حالا. اگر این کار را خودتان انجام داده‌اید، لازم نیست کاری بکنید.`,
      factor: "روش تأیید",
      when: "زمان",
      cta: "بررسی تنظیمات امنیتی",
      notYou: "شما نبودید؟",
      reset: "گذرواژه خود را بازنشانی کنید",
      notYouRest: "و از نشست‌هایی که نمی‌شناسید خارج شوید.",
      reason: "هشدارهای امنیتی همیشه ارسال می‌شوند تا بدانید چه زمانی از حسابتان استفاده شده است.",
    };
  })(),
  "zh-Hans": (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "身份验证器应用" : "通行密钥");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "你的账户已重新生成备用码"
        : c === "added"
          ? `你的账户已添加${label(f)}`
          : `你的账户已移除${label(f)}`;
    return {
      subject: line,
      preview: (c: C, f: F) => `刚刚，${line(c, f)}。`,
      eyebrow: "安全",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `${n}，你好：` : "你好："),
      body: (c: C, f: F) => `刚刚，${line(c, f)}。如果是你本人操作，则无需任何处理。`,
      factor: "验证方式",
      when: "时间",
      cta: "查看你的安全设置",
      notYou: "不是你本人？",
      reset: "重置密码",
      notYouRest: "并退出你不认识的会话。",
      reason: "安全提醒始终会发送，让你知道账户何时被使用。",
    };
  })(),
  fr: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "application d’authentification" : "clé d’accès");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "Les codes de secours de votre compte ont été régénérés"
        : c === "added"
          ? `Une ${label(f)} a été ajoutée à votre compte`
          : `Une ${label(f)} a été supprimée de votre compte`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} à l’instant.`,
      eyebrow: "Sécurité",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `Bonjour ${n},` : "Bonjour,"),
      body: (c: C, f: F) => `${line(c, f)} à l’instant. Si c’était vous, vous n’avez rien à faire.`,
      factor: "Facteur",
      when: "Quand",
      cta: "Vérifier vos paramètres de sécurité",
      notYou: "Ce n’était pas vous ?",
      reset: "Réinitialisez votre mot de passe",
      notYouRest: "et déconnectez les sessions que vous ne reconnaissez pas.",
      reason:
        "Les alertes de sécurité sont toujours envoyées pour que vous sachiez quand votre compte est utilisé.",
    };
  })(),
  es: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "aplicación de autenticación" : "llave de acceso");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "Se regeneraron los códigos de respaldo de tu cuenta"
        : c === "added"
          ? `Se añadió una ${label(f)} a tu cuenta`
          : `Se eliminó una ${label(f)} de tu cuenta`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} hace un momento.`,
      eyebrow: "Seguridad",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `Hola, ${n}:` : "Hola:"),
      body: (c: C, f: F) =>
        `${line(c, f)} hace un momento. Si fuiste tú, no tienes que hacer nada.`,
      factor: "Factor",
      when: "Cuándo",
      cta: "Revisar tu configuración de seguridad",
      notYou: "¿No fuiste tú?",
      reset: "Restablece tu contraseña",
      notYouRest: "y cierra las sesiones que no reconozcas.",
      reason: "Las alertas de seguridad se envían siempre para que sepas cuándo se usa tu cuenta.",
    };
  })(),
  "pt-BR": (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "Um app autenticador" : "Uma chave de acesso");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "Os códigos de backup da sua conta foram gerados novamente"
        : c === "added"
          ? `${label(f)} ${f === "totp" ? "foi adicionado" : "foi adicionada"} à sua conta`
          : `${label(f)} ${f === "totp" ? "foi removido" : "foi removida"} da sua conta`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} agora há pouco.`,
      eyebrow: "Segurança",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `Olá, ${n},` : "Olá,"),
      body: (c: C, f: F) => `${line(c, f)} agora há pouco. Se foi você, não precisa fazer nada.`,
      factor: "Fator",
      when: "Quando",
      cta: "Revisar suas configurações de segurança",
      notYou: "Não foi você?",
      reset: "Redefina sua senha",
      notYouRest: "e encerre as sessões que você não reconhece.",
      reason: "Alertas de segurança são sempre enviados para você saber quando sua conta é usada.",
    };
  })(),
  de: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "eine Authenticator-App" : "ein Passkey");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "Die Backup-Codes Ihres Kontos wurden neu erstellt"
        : c === "added"
          ? `Ihrem Konto wurde ${label(f)} hinzugefügt`
          : `Aus Ihrem Konto wurde ${label(f)} entfernt`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} – gerade eben.`,
      eyebrow: "Sicherheit",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `Hallo ${n},` : "Hallo,"),
      body: (c: C, f: F) =>
        `${line(c, f)} – gerade eben. Wenn Sie das waren, müssen Sie nichts tun.`,
      factor: "Faktor",
      when: "Wann",
      cta: "Sicherheitseinstellungen prüfen",
      notYou: "Nicht Sie?",
      reset: "Setzen Sie Ihr Passwort zurück",
      notYouRest: "und melden Sie Sitzungen ab, die Sie nicht kennen.",
      reason:
        "Sicherheitshinweise werden immer gesendet, damit Sie wissen, wann Ihr Konto verwendet wird.",
    };
  })(),
  tr: (() => {
    type C = FactorChangedEmailProps["change"];
    type F = FactorChangedEmailProps["factor"];
    const label = (f: F) => (f === "totp" ? "kimlik doğrulama uygulaması" : "geçiş anahtarı");
    const line = (c: C, f: F) =>
      f === "backup_codes"
        ? "Hesabınızın yedek kodları yeniden oluşturuldu"
        : c === "added"
          ? `Hesabınıza bir ${label(f)} eklendi`
          : `Hesabınızdan bir ${label(f)} kaldırıldı`;
    return {
      subject: line,
      preview: (c: C, f: F) => `${line(c, f)} — az önce.`,
      eyebrow: "Güvenlik",
      title: line,
      greeting: (n: string | null | undefined) => (n ? `Merhaba ${n},` : "Merhaba,"),
      body: (c: C, f: F) => `${line(c, f)} — az önce. Bu sizseniz yapmanız gereken bir şey yok.`,
      factor: "Doğrulama yöntemi",
      when: "Ne zaman",
      cta: "Güvenlik ayarlarınızı inceleyin",
      notYou: "Siz değil miydiniz?",
      reset: "Parolanızı sıfırlayın",
      notYouRest: "ve tanımadığınız oturumları kapatın.",
      reason:
        "Hesabınızın ne zaman kullanıldığını bilmeniz için güvenlik uyarıları her zaman gönderilir.",
    };
  })(),
});

export const subject = (p: FactorChangedEmailProps) => copy(p.locale).subject(p.change, p.factor);

export default function FactorChangedEmail(p: FactorChangedEmailProps) {
  const t = copy(p.locale);
  const factorLabel =
    p.factor === "totp" ? "Authenticator app" : p.factor === "passkey" ? "Passkey" : "Backup codes";
  return (
    <Layout
      academy={null}
      preview={t.preview(p.change, p.factor)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title(p.change, p.factor)}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{t.body(p.change, p.factor)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.factor, factorLabel],
          [t.when, p.at],
        ]}
      />
      <Cta href={p.reviewUrl}>{t.cta}</Cta>
      <Note>
        {t.notYou} <InlineLink href={p.resetUrl}>{t.reset}</InlineLink> {t.notYouRest}
      </Note>
    </Layout>
  );
}

FactorChangedEmail.PreviewProps = {
  firstName: "Reem",
  change: "added",
  factor: "totp",
  at: "3 Oct 2026, 09:14 UTC",
  reviewUrl: "https://console.academorix.com/settings/security",
  resetUrl: "https://console.academorix.com/forgot-password",
} satisfies FactorChangedEmailProps;
