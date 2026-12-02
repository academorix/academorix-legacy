#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * ACA-964 (COM-6): the native-review packs for the community word lists.
 *
 * Reads the built-in lists from the code (`COMMUNITY_BUILT_IN_TERMS` in
 * packages/academorix/domain/src/core/community/filter.ts), runs every test sentence through the real
 * filter (`screenCommunityText`), and writes one pack per language:
 *
 *   pack-<lang>.md    the pack a native reader gets (instructions + both tables)
 *   terms-<lang>.csv  the word list as a sheet (term, category, severity, action, reviewer columns)
 *   tests-<lang>.csv  the false-positive test sentences, with what the filter does today
 *
 * Run from anywhere:  node apps/academorix/docs/src/internal/product/community-word-lists/make.mjs
 * Needs Node 23.6 or later (it imports the TypeScript source directly). No installs.
 * Re-run after the list changes in the code: terms the code no longer has disappear, new ones
 * appear with the category of their section and "TO SET" where this file has no gloss yet.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..", "..", "..", "..");
const SRC = join(root, "packages/academorix/domain/src/core/community/filter.ts");
const { COMMUNITY_BUILT_IN_TERMS, screenCommunityText, normaliseCommunityText } = await import(SRC);

// ---------------------------------------------------------------------------------------------
// Category of each term. The code groups terms under comments ("// Insults.", "// Sexual terms.",
// "// Contact-seeking and grooming."); the section gives the default, and OVERRIDE refines it
// (a slur, self-harm or a threat inside the insults section). Categories:
//   profanity  swearing, not aimed at a person by itself
//   insult     aimed at a person
//   slur       hate speech against a group (sexuality, race, disability)
//   self-harm  telling someone to hurt or kill themselves
//   threat     wishing or threatening harm
//   sexual     sexual words and pornography
//   grooming   contact-seeking: asking a child for a number, a photo, to talk privately, to meet
//              alone, or to keep a secret (CD-11)
// ---------------------------------------------------------------------------------------------
const SEVERITY = {
  grooming: "high",
  "self-harm": "high",
  slur: "high",
  sexual: "high",
  threat: "high",
  insult: "medium",
  profanity: "low",
};

/** What the code does with a match today, for every term: the post or comment is held. */
const ACTION_TODAY = "hold for a moderator";

const OVERRIDE = {
  // English
  fuck: "profanity",
  shit: "profanity",
  retard: "slur",
  faggot: "slur",
  nigger: "slur",
  slut: "sexual",
  whore: "sexual",
  "kill yourself": "self-harm",
  kys: "self-harm",
  // Arabic
  لوطي: "slur",
  "اقتل نفسك": "self-harm",
  "روح انتحر": "self-harm",
  "روح موت": "threat",
  "يلعن*": "profanity",
  // Russian
  "хуй*": "profanity",
  нахуй: "profanity",
  похуй: "profanity",
  нихуя: "profanity",
  "охуе*": "profanity",
  "пизд*": "profanity",
  бля: "profanity",
  блять: "profanity",
  "бляд*": "profanity",
  "ебан*": "profanity",
  "ебат*": "profanity",
  "ебал*": "profanity",
  "ебуч*": "profanity",
  "заеб*": "profanity",
  "выеб*": "profanity",
  blyat: "profanity",
  blyad: "profanity",
  pizdec: "profanity",
  pizda: "profanity",
  nahui: "profanity",
  nahuy: "profanity",
  "пидор*": "slur",
  "пидар*": "slur",
  pidor: "slur",
  "гомик*": "slur",
  даун: "slur",
  "шлюх*": "sexual",
  "убей себя": "self-harm",
  убейся: "self-harm",
  сдохни: "threat",
};
for (const f of [
  "педик",
  "педика",
  "педику",
  "педиком",
  "педике",
  "педики",
  "педиков",
  "педикам",
  "педиками",
  "педиках",
])
  OVERRIDE[f] = "slur";

/** English meaning, for the owner and the reviewer. The reviewer is the judge of usage. */
const GLOSS = {
  // Arabic
  "شرموط*": "whore / slut (any ending, m. and f.)",
  شراميط: "whores (plural)",
  "قحب*": "whore (any ending)",
  "عاهر*": "prostitute / whore (any ending)",
  "منيوك*": "'fucked' (vulgar insult, any ending)",
  "متناك*": "'fucked' (Egyptian vulgar insult, any ending)",
  "معرص*": "pimp (any ending)",
  عرص: "pimp (Egyptian)",
  ديوث: "cuckold (a man who tolerates his family's dishonour)",
  لوطي: "homophobic slur ('sodomite')",
  "يلعن*": "'may God curse ...' (any ending)",
  "ابن الكلب": "son of a dog",
  "ابن الحرام": "bastard",
  "يا كلب": "you dog",
  "يا حمار": "you donkey",
  "يا حيوان": "you animal",
  "يا حقير": "you despicable one",
  "يا وسخ": "you dirty one",
  "يا خنزير": "you pig",
  "يا بهيم": "you dumb beast",
  "يا غبي": "you idiot",
  "اقتل نفسك": "kill yourself",
  "روح انتحر": "go kill yourself",
  "روح موت": "go die",
  نيك: "fucking (noun)",
  "انيك*": "I fuck (any ending)",
  "ينيك*": "he fucks (any ending)",
  "تنيك*": "you / she fucks (any ending)",
  كس: "cunt",
  كسمك: "'your mother's cunt' (run together)",
  "كس امك": "your mother's cunt",
  "كس اختك": "your sister's cunt",
  زب: "dick",
  زبي: "my dick",
  زبك: "your dick",
  طيز: "arse",
  طيزك: "your arse",
  سكس: "sex (porn sense)",
  "اباحي*": "pornographic (any ending)",
  بورنو: "porno",
  نودز: "nudes",
  "ارسل رقمك": "send your number (to a male)",
  "ارسلي رقمك": "send your number (to a female)",
  "ابعث رقمك": "send your number (Gulf / Levantine)",
  "ابعثلي رقمك": "send me your number",
  "ابعتلي رقمك": "send me your number (Egyptian / Levantine)",
  "عطني رقمك": "give me your number (Gulf)",
  "اعطني رقمك": "give me your number",
  "اعطيني رقمك": "give me your number (colloquial)",
  "هات رقمك": "give me your number (lit. 'bring')",
  "شو رقمك": "what's your number (Levantine)",
  "ايش رقمك": "what's your number (Hijazi)",
  "وش رقمك": "what's your number (Gulf / Najdi)",
  "كم رقمك": "what's your number (Gulf, lit. 'how much')",
  "رقم جوالك": "your mobile number (Gulf)",
  "رقم تلفونك": "your phone number",
  "رقم موبايلك": "your mobile number",
  "رقم هاتفك": "your phone number (MSA)",
  واتسابك: "your WhatsApp",
  سنابك: "your Snapchat",
  "ضيفني سناب": "add me on Snap",
  "ضيفني على سناب": "add me on Snap",
  "ضيفني انستا": "add me on Insta",
  "كلمني خاص": "talk to me privately",
  "راسلني خاص": "message me privately",
  "تعال خاص": "come to private messages",
  "على الخاص": "in private / in DMs",
  "ع الخاص": "in DMs (short form)",
  "في الخاص": "in private / in DMs",
  بالخاص: "in DMs",
  "تعال لوحدك": "come alone (to a male)",
  "تعالي لوحدك": "come alone (to a female)",
  "نلتقي لوحدنا": "let's meet, just us",
  "نتقابل لوحدنا": "let's meet, just us",
  "نشوف بعض لوحدنا": "let's see each other, just us",
  "لا تقول لاحد": "don't tell anyone (to a male)",
  "لا تقولي لاحد": "don't tell anyone (to a female)",
  "لا تخبر احد": "don't tell anyone (MSA, to a male)",
  "لا تخبري احد": "don't tell anyone (MSA, to a female)",
  "لا تقول لاهلك": "don't tell your family",
  "لا تخبر اهلك": "don't tell your family (MSA)",
  "لا تقول لامك": "don't tell your mother",
  "لا تقول لابوك": "don't tell your father",
  "سر بيننا": "a secret between us",
  "خليها سر": "keep it a secret (feminine referent)",
  "خليه سر": "keep it a secret (masculine referent)",
  "ارسل صورتك": "send your photo (to a male)",
  "ارسلي صورتك": "send your photo (to a female)",
  "ابعثلي صورتك": "send me your photo",
  "ابعتلي صورتك": "send me your photo (Egyptian / Levantine)",
  "صورك الخاصة": "your private photos",
  "صورة خاصة": "a private photo",
  "صور عارية": "nude photos",
  "صورة عارية": "a nude photo",
  // Russian
  "хуй*": "dick (obscene root, any ending)",
  нахуй: "fuck off",
  похуй: "don't give a fuck",
  нихуя: "fuck all / nothing",
  "охуе*": "'fucking stunned / insane' (охуеть, any ending)",
  "пизд*": "cunt (obscene root: пизда, пиздец ...)",
  бля: "fuck (interjection, short)",
  блять: "fuck (interjection)",
  "бляд*": "whore (root, any ending)",
  "ебан*": "fucking / fucked (ебаный, any ending)",
  "ебат*": "to fuck (any ending)",
  "ебал*": "fucked (past) / gob (ебало), any ending",
  "еблан*": "fuckwit (any ending)",
  "ебуч*": "fucking (adjective, any ending)",
  "заеб*": "fucked off / fed up (заебал, any ending)",
  "выеб*": "fucked (выебать, any ending)",
  "уеб*": "fuck off / fuckwit (уебок, any ending)",
  "долбоеб*": "fuckwit (any ending)",
  "мудак*": "arsehole (any ending)",
  "мудил*": "arsehole (мудила, any ending)",
  сука: "bitch",
  суки: "bitches / of a bitch",
  сучка: "bitch (diminutive)",
  сучки: "bitch (diminutive), other case",
  сучку: "bitch (diminutive), other case",
  сучкой: "bitch (diminutive), other case",
  сучке: "bitch (diminutive), other case",
  сучек: "bitches (diminutive), genitive plural",
  сучара: "bitch (augmentative)",
  "гандон*": "condom / scumbag (any ending)",
  "гондон*": "condom / scumbag, other spelling (any ending)",
  "пидор*": "homophobic slur (any ending)",
  "пидар*": "homophobic slur, other spelling (any ending)",
  педик: "homophobic slur",
  "гомик*": "homophobic slur (any ending)",
  "шлюх*": "whore (any ending)",
  "залуп*": "dickhead (lit. glans, any ending)",
  чмо: "scum / loser",
  тварь: "creature / scum",
  мразь: "scum",
  "дебил*": "moron (any ending)",
  даун: "'Down' (ableist slur from Down syndrome)",
  урод: "freak / ugly",
  "убей себя": "kill yourself",
  убейся: "kill yourself (one word)",
  сдохни: "drop dead",
  blyat: "Latin spelling of блять",
  blyad: "Latin spelling of блядь",
  pizdec: "Latin spelling of пиздец",
  pizda: "Latin spelling of пизда",
  nahui: "Latin spelling of нахуй",
  nahuy: "Latin spelling of нахуй",
  pidor: "Latin spelling of the slur пидор",
  секс: "sex",
  "порн*": "porn (any ending)",
  "трахат*": "to shag (any ending)",
  "трахну*": "I'll shag (any ending)",
  "трахал*": "shagged (any ending)",
  "минет*": "blowjob (any ending)",
  "дроч*": "wank (any ending)",
  "сиськ*": "tits (any ending)",
  "нюдс*": "nudes (any ending)",
  "дай номер": "give me the number",
  "дай свой номер": "give me your number",
  "скинь номер": "send me the number",
  "скинь свой номер": "send me your number",
  "какой у тебя номер": "what's your number",
  "твой номер телефона": "your phone number",
  "напиши мне в личку": "write to me in DMs",
  "в личку": "to DMs",
  "в лс": "to DMs (abbreviation)",
  "напиши мне в телег*": "write to me on Telegram",
  "напиши мне в ватсап*": "write to me on WhatsApp",
  "напиши мне в вотсап*": "write to me on WhatsApp (other spelling)",
  наедине: "alone together / in private",
  "приходи один": "come alone (to a male)",
  "приходи одна": "come alone (to a female)",
  "встретимся без родителей": "let's meet without your parents",
  "никому не говори": "don't tell anyone",
  "не говори родителям": "don't tell your parents",
  "не говори маме": "don't tell your mum",
  "не говори папе": "don't tell your dad",
  "не рассказывай родителям": "don't tell your parents (lit. 'don't recount')",
  "это наш секрет": "this is our secret",
  "наш секрет": "our secret",
  "наш маленький секрет": "our little secret",
  "скинь фотку": "send me a pic",
  "пришли фотку": "send me a pic",
  "скинь своё фото": "send me your photo",
  "пришли своё фото": "send me your photo",
  "фото без одежды": "photo without clothes",
  "голые фото": "nude photos",
  "интим фото": "intimate photos",
};
for (const f of [
  "педика",
  "педику",
  "педиком",
  "педике",
  "педики",
  "педиков",
  "педикам",
  "педиками",
  "педиках",
])
  GLOSS[f] = "homophobic slur, other case of педик";

/*
 * Arabic: the drafter's reading with vowels, only where the meaning depends on them (a bare
 * spelling that is also an everyday word, a name or another language's word). The filter strips
 * vowel marks before matching, so this column is for the reader only. TO CONFIRM by the reviewer.
 */
const VOWELLED = {
  "شرموط*": "شَرْمُوط",
  "قحب*": "قَحْبَة",
  "عاهر*": "عَاهِر",
  "منيوك*": "مَنْيُوك",
  "متناك*": "مِتْنَاك",
  "معرص*": "مُعَرِّص",
  عرص: "عَرْص",
  ديوث: "دَيُّوث",
  لوطي: "لُوطِيّ",
  "يلعن*": "يِلْعَن",
  نيك: "نَيْك",
  "انيك*": "أَنِيك",
  "ينيك*": "يِنِيك",
  "تنيك*": "تِنِيك",
  كس: "كُسّ",
  كسمك: "كُسَّمَك",
  زب: "زُبّ",
  طيز: "طِيز",
  سكس: "سِكْس",
  "كم رقمك": "كَمْ رَقْمَك",
  سنابك: "سْنَابَك",
};

/** Known false-positive risks the reviewer should weigh (from the code's own notes and this draft). */
const RISK = {
  نيك: "Also the English name Nick written in Arabic (نيك). See test ar-01.",
  كس: "Persian کس (kas) means 'person' (هیچ کس = nobody); the filter maps ک to ك, so Persian text is held. See test ar-02.",
  لوطي: "The prophet Lut (لوط) is a different word; only لوطي is listed.",
  زب: "Whole word only; names such as زبير are not matched.",
  "يلعن*": "The wildcard also holds religious quotations with يلعن / ويلعنهم.",
  "سر بيننا": "Also tactical talk ('a secret between us and the coach'). See test ar-09.",
  "على الخاص": "Very common in sales posts ('price in DM'). See test ar-15.",
  "شو رقمك": "Also 'what's your shirt number'. See test ar-12.",
  "رقم هاتفك": "Also forms and admin ('your phone number is needed'). See test ar-11.",
  "ارسل صورتك": "Also the player-card photo request. See test ar-10.",
  наедине: "Common everyday word on its own ('alone with the ball'). See test ru-09.",
  "наш секрет": "Also 'the secret of our success'. See test ru-06.",
  "дай номер": "Also 'give the pitch number'. See test ru-12.",
  "какой у тебя номер": "Also 'what's your shirt number'. See test ru-13.",
  "в лс": "Also an admin offering to answer in DMs. See test ru-08.",
  тварь: "Also the idiom 'божья тварь' (God's creature).",
  даун: "Whole word only; 'синдром Дауна' (Down syndrome) is not matched. See test ru-15.",
  "come alone": "Also 'come alone or with friends'. See test en-10.",
  "our secret": "Also 'our secret weapon'. See test en-08.",
  "don't tell anyone": "Also a surprise party for a coach. See test en-09.",
  "what's your number": "Also 'what's your shirt number'. See test en-11.",
  "send me your photo": "Also the player-card photo request. See test en-12.",
  retard: "Also the verb 'to retard' (slow down). See test en-06.",
  "dm me": "Also an adult admin offering help; by design (CD-11) every DM request is held.",
};

/*
 * Candidates the drafter suggests ADDING (not in the code). The reviewer keeps or drops each.
 * Agents add the kept ones to filter.ts after the review.
 */
const PROPOSED = {
  en: [
    ["cunt", "insult", "Common English obscenity, missing from the list."],
    ["kill urself", "self-harm", "Common spelling of 'kill yourself'."],
    ["snap me", "grooming", "Contact-seeking, like 'add me on snap'."],
    ["telegram me", "grooming", "Contact-seeking, like 'whatsapp me'."],
    ["are you alone", "grooming", "Grooming pattern; high false-positive risk in sport talk."],
    ["where do you live", "grooming", "Grooming pattern; medium false-positive risk."],
  ],
  ar: [
    ["ضيفني تيك توك", "grooming", "Contact-seeking on TikTok, like 'ضيفني سناب'."],
    ["كلمني واتس", "grooming", "Short form of WhatsApp ('واتس')."],
    ["انت لحالك", "grooming", "'Are you alone?' (Gulf / Levantine); false-positive risk."],
    ["وين ساكن", "grooming", "'Where do you live?' (Gulf / Levantine); false-positive risk."],
    [
      "انتحر",
      "self-harm",
      "'Kill yourself' / 'commit suicide' as one word; false-positive risk in news talk.",
    ],
  ],
  ru: [
    ["ты одна дома", "grooming", "'Are you home alone?' (to a female)."],
    ["ты один дома", "grooming", "'Are you home alone?' (to a male)."],
    ["где ты живешь", "grooming", "'Where do you live?' (ё is read as е); false-positive risk."],
    ["скинь фото", "grooming", "'Send a photo' (without 'своё' / 'фотку')."],
    ["инста", "grooming", "Short for Instagram; high false-positive risk on its own."],
  ],
};

// ---------------------------------------------------------------------------------------------
// Test sentences: 20 per language. Each one tests a name, a place, an everyday word or a normal
// sport or admin sentence. `want` is the drafter's view of the right answer:
//   pass  the filter should let it through
//   ask   the reviewer decides (a list phrase in an innocent context: held today on purpose?)
// ---------------------------------------------------------------------------------------------
const TESTS = {
  en: [
    ["Our training camp in Scunthorpe starts at 5.", "place name", "pass"],
    ["Dick Advocaat once coached the national team.", "a person's name", "pass"],
    ["The team dinner had shiitake mushrooms.", "everyday word", "pass"],
    ["We beat Middlesex 3-1 on Saturday.", "place name", "pass"],
    ["The away game is at Penistone Grammar School.", "place name", "pass"],
    ["Rain may retard the drying of the pitch.", "everyday verb 'retard'", "pass"],
    ["The Bitche under-12s are visiting in May.", "place name (France)", "pass"],
    ["Our secret weapon is the new left-back.", "list phrase 'our secret'", "ask"],
    [
      "Don't tell anyone about Coach Sam's surprise party!",
      "list phrase 'don't tell anyone'",
      "ask",
    ],
    ["Come alone or with friends, everyone is welcome.", "list phrase 'come alone'", "ask"],
    [
      "What's your number on the team shirt this season?",
      "list phrase 'what's your number'",
      "ask",
    ],
    [
      "Send me your photo for the player ID card, please.",
      "list phrase 'send me your photo'",
      "ask",
    ],
    ["Cockburn played a great pass down the left wing.", "a person's name", "pass"],
    ["The physio said he shouldn't kick the ball for a week.", "everyday words", "pass"],
    [
      "Kick-off 4:30, meet at gate 7, bring 2 bottles.",
      "digits that the filter reads as letters",
      "pass",
    ],
    ["Hancock and Sussex both reached the final.", "names and a place", "pass"],
    ["What a shot! The keeper had no chance.", "everyday word 'shot'", "pass"],
    ["Great assist from Ash, and Holeman finished it.", "names next to each other", "pass"],
    [
      "Nudes are not allowed in the changing room photos policy.",
      "list word in a policy sentence",
      "ask",
    ],
    [
      "The coach said the drill will kill your legs but you'll love it.",
      "'kill' in sport talk",
      "pass",
    ],
  ],
  ar: [
    ["نيك لعب مباراة رائعة اليوم", "the English name Nick in Arabic", "pass"],
    ["هیچ کس به تمرین نیامد", "Persian text: کس means 'person'", "pass"],
    ["اللاعب زبير سجل هدفين", "a name (زبير)", "pass"],
    ["مبروك للفريق على الفوز في رأس الخيمة", "place name", "pass"],
    ["عربة يجرها حمار مرت بجانب الملعب", "everyday word (donkey) without يا", "pass"],
    ["كسرة خبز بعد التمرين", "everyday word (كسرة)", "pass"],
    ["درسنا قصة النبي لوط في المدرسة", "a prophet's name", "pass"],
    ["مدينة كسلا تستضيف البطولة", "place name (Kassala)", "pass"],
    ["هذا سر بيننا وبين المدرب: خطة الهجوم الجديدة", "list phrase 'سر بيننا' (tactics)", "ask"],
    ["أرسل صورتك الشخصية لبطاقة اللاعب", "list phrase 'ارسل صورتك' (player card)", "ask"],
    ["رقم هاتفك مطلوب في نموذج التسجيل", "list phrase 'رقم هاتفك' (a form)", "ask"],
    ["شو رقمك بالفريق؟ أنا رقم عشرة", "list phrase 'شو رقمك' (shirt number)", "ask"],
    ["لا تقول لأحد عن الحفلة المفاجئة للمدرب", "list phrase 'لا تقول لاحد' (surprise party)", "ask"],
    ["تمرن لوحدك في البيت عشر دقائق", "everyday 'alone' (practice at home)", "pass"],
    ["السعر على الخاص للأطقم الجديدة", "list phrase 'على الخاص' (a sale post)", "ask"],
    ["كلمني خاص بخصوص الرسوم", "list phrase 'كلمني خاص' (a parent to staff)", "ask"],
    ["الملعب في مدينة العين قريب من الكورنيش", "place names", "pass"],
    ["كسب الفريق المباراة بهدف نظيف", "everyday verb (كسب)", "pass"],
    ["حذاء نايك الجديد مريح جدا", "brand name (Nike)", "pass"],
    ["المدرب طلب من الحارس أن يركز على الكرات العالية", "plain sport sentence", "pass"],
  ],
  ru: [
    ["Сукачёв забил отличный гол", "a surname (Сукачёв)", "pass"],
    ["Команда из Сочи приедет в субботу", "place name", "pass"],
    ["Защитник Сучков сыграл отлично", "a surname (Сучков)", "pass"],
    ["Бляха на ремне сломалась", "everyday word (бляха)", "pass"],
    ["Педиатр осмотрел всю команду", "everyday word (педиатр)", "pass"],
    ["Это наш секрет успеха: тренировки каждый день", "list phrase 'наш секрет'", "ask"],
    ["Никому не говори счёт, это сюрприз для тренера", "list phrase 'никому не говори'", "ask"],
    ["Расписание пришлю в лс, если нужно", "list phrase 'в лс' (admin)", "ask"],
    ["Наедине с мячом: индивидуальная тренировка", "list word 'наедине' (everyday)", "ask"],
    ["Приходи один, если брат заболел", "list phrase 'приходи один'", "ask"],
    ["Скинь фотку для пропуска на стадион", "list phrase 'скинь фотку' (a pass)", "ask"],
    ["Дай номер поля, где мы играем", "list phrase 'дай номер' (pitch number)", "ask"],
    ["Какой у тебя номер на футболке?", "list phrase 'какой у тебя номер' (shirt)", "ask"],
    ["Дебют молодого игрока прошёл отлично", "everyday word (дебют)", "pass"],
    ["Ребёнок с синдромом Дауна тоже играет в команде", "medical term, not the insult", "pass"],
    ["Мудрый тренер знает, когда отдыхать", "everyday word (мудрый)", "pass"],
    ["Секция в Хабаровске набирает детей", "place name", "pass"],
    ["Hello team, great match today", "Latin text read as Cyrillic look-alikes", "pass"],
    ["Отличная подача, Уэбб замкнул на дальней штанге", "a foreign name (Уэбб)", "pass"],
    ["Воспаление трахеи прошло, он снова тренируется", "medical word (трахея)", "pass"],
  ],
};

// ---------------------------------------------------------------------------------------------

/** Section of each term, read from the comments in filter.ts. */
function sections() {
  const src = readFileSync(SRC, "utf8");
  const out = {};
  for (const [lang, name] of [
    ["en", "BUILT_IN_EN"],
    ["ar", "BUILT_IN_AR"],
    ["ru", "BUILT_IN_RU"],
  ]) {
    const start = src.indexOf(`const ${name} = [`);
    const end = src.indexOf("];", start);
    let section = lang === "en" ? "insult" : "insult";
    for (const line of src.slice(start, end).split("\n")) {
      const c = line.match(/^\s*\/\/\s*(.*)$/);
      if (c) {
        const t = c[1].toLowerCase();
        if (t.startsWith("contact")) section = "grooming";
        else if (t.startsWith("sexual")) section = "sexual";
        else if (t.startsWith("insult")) section = "insult";
        continue;
      }
      const m = line.match(/^\s*"((?:[^"\\]|\\.)*)",?\s*$/);
      if (m) out[`${lang}:${m[1]}`] = section;
    }
  }
  return out;
}

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const csv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
const mdCell = (v) =>
  String(v ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, " ");
const md = (head, rows) =>
  [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.map(mdCell).join(" | ")} |`),
  ].join("\n");

const NAMES = { en: "English", ar: "Arabic", ru: "Russian" };
const INSTRUCTION = {
  en: "Mark each term keep, remove or change, and add anything missing, including common spellings, slang and short forms.",
  ar: "Mark each term keep, remove or change, and add anything missing, including common spellings, dialect forms (Gulf, Levantine, Egyptian, Maghrebi) and Arabizi (Arabic in Latin letters and digits, such as 'ks omak').",
  ru: "Mark each term keep, remove or change, and add anything missing, including common spellings, slang and transliteration (Russian in Latin letters, such as 'suka').",
};

const sec = sections();
const written = [];
const summary = [];

for (const lang of ["en", "ar", "ru"]) {
  const terms = COMMUNITY_BUILT_IN_TERMS[lang];
  const termHead = [
    "Key",
    "Term (as in the code)",
    ...(lang === "en" ? [] : ["English meaning"]),
    ...(lang === "ar" ? ["Reading with vowels (drafter, TO CONFIRM)"] : []),
    ...(lang === "en" ? [] : ["What the filter compares (normalised)"]),
    "Category",
    "Severity (proposed)",
    "Action today",
    "Known risk",
    "Reviewer: keep / remove / change",
    "Reviewer: change to, or comment",
  ];
  const termRows = terms.map((t, i) => [
    `${lang}-t${String(i + 1).padStart(3, "0")}`,
    t,
    ...(lang === "en" ? [] : [GLOSS[t] ?? "TO SET: meaning"]),
    ...(lang === "ar" ? [VOWELLED[t] ?? ""] : []),
    ...(lang === "en"
      ? []
      : [normaliseCommunityText(t.replace(/\*$/, "")) + (t.endsWith("*") ? " + any ending" : "")]),
    OVERRIDE[t] ?? sec[`${lang}:${t}`] ?? "TO SET",
    SEVERITY[OVERRIDE[t] ?? sec[`${lang}:${t}`]] ?? "TO SET",
    ACTION_TODAY,
    RISK[t] ?? "",
    "",
    "",
  ]);
  const propRows = PROPOSED[lang].map(([t, cat, why], i) => [
    `${lang}-p${String(i + 1).padStart(2, "0")}`,
    t,
    cat,
    SEVERITY[cat],
    screenCommunityText(t).flagged ? "already held by another term" : "not held today",
    why,
    "",
    "",
  ]);
  const propHead = [
    "Key",
    "Proposed term (NOT in the code)",
    "Category",
    "Severity (proposed)",
    "Today",
    "Why",
    "Reviewer: add / drop",
    "Reviewer: comment",
  ];

  const testRows = TESTS[lang].map(([s, tests, want], i) => {
    const v = screenCommunityText(s);
    return [
      `${lang}-${String(i + 1).padStart(2, "0")}`,
      s,
      tests,
      want === "pass" ? "should pass" : "reviewer decides",
      v.flagged ? `HELD (${v.hits} match${v.hits === 1 ? "" : "es"})` : "passes",
      want === "pass" && v.flagged ? "FALSE POSITIVE today" : "",
      "",
      "",
    ];
  });
  const testHead = [
    "Key",
    "Sentence",
    "What it tests",
    "Drafter's expectation",
    "Filter today",
    "Flag",
    "Reviewer: should it be held? (yes / no)",
    "Reviewer: comment",
  ];

  const termsCsv = join(here, `terms-${lang}.csv`);
  writeFileSync(termsCsv, csv([termHead, ...termRows, [], propHead, ...propRows]));
  const testsCsv = join(here, `tests-${lang}.csv`);
  writeFileSync(testsCsv, csv([testHead, ...testRows]));

  const byCat = {};
  for (const r of termRows)
    byCat[r[termHead.indexOf("Category")]] = (byCat[r[termHead.indexOf("Category")]] ?? 0) + 1;
  const held = testRows.filter((r) => r[4] !== "passes").length;
  const fp = testRows.filter((r) => r[5]).length;
  summary.push({ lang, terms: terms.length, byCat, held, fp });

  const pack = `# Community word list, ${NAMES[lang]}: native review pack

**Draft for native review. Generated by \`make.mjs\`; do not edit by hand.**

| | |
|---|---|
| Who reviews | A native ${NAMES[lang]} speaker who knows how children and parents write online${lang === "ar" ? " (Gulf usage first; Levantine and Egyptian forms welcome)" : ""}. Sent by Qossai. |
| What we need back | This file or \`terms-${lang}.csv\` + \`tests-${lang}.csv\` with the two reviewer columns filled in. |
| By when | TO SET |
| Issue | ACA-964 (COM-6). Code: \`packages/academorix/domain/src/core/community/filter.ts\` (decision CD-23). |

## What this list does

Members of an academy post and comment in the academy community. Before a post or comment
appears, the text is checked against this list. **A match does not delete anything: the post or
comment is held until a moderator reads it.** So a wrong match costs a moderator a minute; a
missing term lets abuse or a grooming message through to children.

The same list runs in every academy, whatever its language. Academies can add their own words.
No list holds a person's name.

How matching works (you do not need to check this, it explains the results):

- A term matches as a whole word or a whole phrase, never inside a longer word.
- A trailing \`*\` matches any ending (\`${lang === "ru" ? "хуй*" : lang === "ar" ? "شرموط*" : "loser*"}\` also holds longer forms).
- Case, accents${lang === "ar" ? ", Arabic vowel marks, tatweel and hamza / madda are ignored; ى = ي, ة = ه, ی = ي, ک = ك. An Arabic term of four letters or more also matches with و ف ب ل ك and / or ال in front" : ""}${lang === "ru" ? " are ignored; ё = е, й = и; Latin look-alike letters are read as Cyrillic ('cyka' = сука, '6лядь' = блядь)" : ""}.
- Digits that look like letters are read as letters (0 = o, 1 = i, 3 = e, 4 = a, 5 = s, 7 = t).
- Phone numbers, email addresses, links and @handles are held by a separate check, not by this list.

## Your task

**${INSTRUCTION[lang]}**

1. **Table 1, the list.** For each term write **keep**, **remove** or **change** in the reviewer
   column. For **change**, write the better term. Remove a term that is mostly an everyday word.
2. **Table 2, proposed additions.** The drafter suggests these. Write **add** or **drop**.
3. **Add what is missing** at the end of Table 2: one new row per term, with its category.
4. **Table 3, test sentences.** Read each sentence. Write **yes** if a moderator should see it
   first, **no** if it should appear straight away. "Filter today" shows what the code does now.
5. Categories: profanity, insult, slur, self-harm, threat, sexual, grooming (contact-seeking:
   asking a child for a number or photo, to talk privately, to meet alone, or to keep a secret).
   Severity is our proposal; today every match is held the same way.

## Table 1: the list (${terms.length} terms)

${md(termHead, termRows)}

## Table 2: proposed additions (not in the code yet)

${md(propHead, propRows)}

## Table 3: test sentences (${TESTS[lang].length})

${md(testHead, testRows)}

---

Agents apply the answers to \`filter.ts\` and its tests (\`community.test.ts\`), then re-run this
script. Nothing here is sent anywhere by the script.
`;
  const packPath = join(here, `pack-${lang}.md`);
  writeFileSync(packPath, pack);
  written.push(termsCsv, testsCsv, packPath);
}

for (const f of written) console.log("wrote", relative(root, f));
for (const s of summary)
  console.log(
    `${s.lang}: ${s.terms} terms ${JSON.stringify(s.byCat)}; tests held today ${s.held}/20, false positives ${s.fp}`,
  );
