/**
 * Russian for the "apps" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Download hub
  "The console for academy staff on Mac, Windows and Linux. The app for coaches, families and athletes on iPhone, iPad and Android. Free to download; you sign in with the account your academy invited.":
    "Панель управления для сотрудников академии — на Mac, Windows и Linux. Приложение для тренеров, семей и спортсменов — на iPhone, iPad и Android. Скачивание бесплатное; входите с аккаунтом, на который вас пригласила академия.",
  "Version {version} · {date}": "Версия {version} · {date}",
  "one download for Apple silicon and Intel": "один файл для Apple silicon и Intel",
  "Signed and notarised by Apple": "Подписано и нотаризовано Apple",
  "What's new in {version}": "Что нового в {version}",
  "Other devices and files": "Другие устройства и файлы",
  "Each app signs in with the same account.":
    "В каждое приложение входят с одним и тем же аккаунтом.",
  Linux: "Linux",
  "A 64-bit distribution from 2022 or later. AppImage for any, .deb for Debian and Ubuntu.":
    "64-разрядный дистрибутив 2022 года или новее. AppImage подойдёт для любого, .deb — для Debian и Ubuntu.",
  AppImage: "AppImage",
  ".deb": ".deb",
  "iPhone, iPad and Android": "iPhone, iPad и Android",
  "iOS or iPadOS 16.4 or later, or Android 7.0 or later.":
    "iOS или iPadOS 16.4 и новее, либо Android 7.0 и новее.",
  "Free for families and athletes.": "Бесплатно для семей и спортсменов.",
  "Scan to get the app": "Наведите камеру, чтобы скачать приложение",
  "QR code that opens academorix.com/app: the App Store or Google Play on your phone":
    "QR-код, который открывает academorix.com/app: App Store или Google Play на вашем телефоне",
  "No download needed": "Скачивать ничего не нужно",
  "The console in any modern browser": "Панель управления в любом современном браузере",
  "Open console.academorix.com and install it from the browser: it opens in its own window, like an app. Sign in first, then:":
    "Откройте console.academorix.com и установите его из браузера: он откроется в отдельном окне, как обычное приложение. Сначала войдите в аккаунт, затем:",
  "Chrome or Edge:": "Chrome или Edge:",
  "choose Install in the address bar, then Install":
    "нажмите «Установить» в адресной строке, затем ещё раз «Установить»",
  "Safari on a Mac:": "Safari на Mac:",
  "File, then Add to Dock": "«Файл», затем «Добавить в Dock»",
  "Safari on iPhone or iPad:": "Safari на iPhone или iPad:",
  "Share, then Add to Home Screen": "«Поделиться», затем «На экран „Домой“»",
  "Open the console": "Открыть панель управления",
  "The Academorix console on a Mac: today's sessions with the registers taken":
    "Панель управления Academorix на Mac: сегодняшние занятия с отмеченной посещаемостью",
  "The Academorix app on an iPhone: a family's home with the next session and the pickup code ready":
    "Приложение Academorix на iPhone: главный экран семьи с ближайшим занятием и готовым кодом для забора ребёнка",

  // Desktop files
  "The same console as the web, in its own window, with automatic updates. Check a download against its SHA-256 checksum before you install it.":
    "Та же панель управления, что и в браузере, в отдельном окне, с автоматическими обновлениями. Перед установкой сверьте загруженный файл с его контрольной суммой SHA-256.",
  "Released {date}": "Выпущено {date}",
  "Release notes": "Что изменилось",
  File: "Файл",
  For: "Для",
  Size: "Размер",
  "Mac, Apple silicon and Intel": "Mac, Apple silicon и Intel",
  "Windows, x64 (also runs on Arm)": "Windows, x64 (работает и на Arm)",
  "Windows on Arm": "Windows на Arm",
  "Linux, any distribution": "Linux, любой дистрибутив",
  "Linux, Debian and Ubuntu": "Linux, Debian и Ubuntu",
  "Download {file}": "Скачать {file}",
  "Copy the SHA-256 checksum of {file}": "Скопировать контрольную сумму SHA-256 файла {file}",
  Copied: "Скопировано",
  "Every file comes from downloads.academorix.com. The Mac app is signed with our Apple Developer ID and notarised by Apple. The Windows installer is not code signed yet.":
    "Все файлы загружаются с downloads.academorix.com. Приложение для Mac подписано нашим Apple Developer ID и нотаризовано Apple. Установщик для Windows пока не имеет цифровой подписи.",

  // First launch
  "In the app": "В приложении",
  "One click from your dock or taskbar, and you stay signed in.":
    "Один клик из Dock или панели задач, и вы остаётесь в аккаунте.",
  "Updates install themselves, so every computer runs the latest version.":
    "Обновления устанавливаются сами, поэтому на каждом компьютере стоит последняя версия.",
  "The front-desk check-in station, full screen, with a barcode scanner.":
    "Стойка регистрации на ресепшене во весь экран, со сканером штрихкодов.",
  "Installed in a minute": "Установка за минуту",
  "Mac:": "Mac:",
  "open the download and drag Academorix to Applications. It opens like any other app.":
    "откройте скачанный файл и перетащите Academorix в папку «Программы». Приложение запускается как любое другое.",
  "Windows:": "Windows:",
  "run the installer. It is not code signed yet, so Windows may warn about an unknown publisher: choose More info, then Run anyway.":
    "запустите установщик. Цифровой подписи у него пока нет, поэтому Windows может предупредить о неизвестном издателе: нажмите «Подробнее», затем «Выполнить в любом случае».",
  "Linux:": "Linux:",
  "make the AppImage executable and open it, or install the .deb with your software centre.":
    "сделайте файл AppImage исполняемым и откройте его либо установите .deb через центр приложений.",
  "with the email or phone your academy invited. The app opens your browser to confirm it is you, once.":
    "с той почтой или телефоном, на которые вас пригласила академия. Один раз приложение откроет браузер, чтобы подтвердить, что это вы.",

  // Install tour
  "Install and first launch": "Установка и первый запуск",
  "From download to your academy in a minute": "От загрузки до вашей академии за минуту",
  "What staff see on a Mac and on the first day with the app.":
    "Что видят сотрудники на Mac и в первый день работы с приложением.",
  "The Mac disk image: drag Academorix to Applications":
    "Образ диска на Mac: перетащите Academorix в папку «Программы»",
  "On a Mac, drag the app to Applications. It is notarised, so it opens straight away.":
    "На Mac перетащите приложение в папку «Программы». Оно нотаризовано, поэтому открывается сразу.",
  "First launch: Welcome to Academorix, with Sign in in your browser and Skip":
    "Первый запуск: «Добро пожаловать в Academorix» с кнопками «Войти в браузере» и «Пропустить»",
  "The first launch says hello in under five seconds, and you can skip it.":
    "Первый запуск приветствует вас меньше пяти секунд, и его можно пропустить.",
  "Waiting for the browser to confirm the sign-in, with Open the browser again and Cancel":
    "Ожидание подтверждения входа в браузере, с кнопками «Открыть браузер снова» и «Отмена»",
  "Sign-in happens in your browser, once; the app waits and says so.":
    "Вход выполняется в браузере, один раз; приложение ждёт и сообщает об этом.",
  "The browser asks Mariam Saleh to open the desktop app on this Mac":
    "Браузер предлагает Мариам Салех открыть настольное приложение на этом Mac",
  "The browser shows who is signing in before it hands over to the app.":
    "Браузер показывает, кто входит в аккаунт, прежде чем передать управление приложению.",
  "The console in the desktop app with a notice: version 1.4.3 is ready, Restart now":
    "Панель управления в настольном приложении с уведомлением: версия 1.4.3 готова, «Перезапустить сейчас»",
  "Updates download by themselves and wait for a restart that suits you.":
    "Обновления загружаются сами и ждут перезапуска, когда вам удобно.",
  "The desktop app offline: the console as it was at 16:32, read only, with Try again":
    "Настольное приложение без связи: панель управления в том виде, как была в 16:32, только для чтения, с кнопкой «Повторить»",
  "With no connection, the app keeps the last console on screen, read only, and tries again.":
    "Без связи приложение оставляет на экране последнюю версию панели управления, только для чтения, и пробует подключиться снова.",

  // Beta
  "Tell us what works and what doesn't. We read every report.":
    "Расскажите, что работает, а что нет. Мы читаем каждое сообщение.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {};
