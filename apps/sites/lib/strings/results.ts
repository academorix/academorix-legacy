import type { SiteLocale } from "@academorix/domain";

/*
 * Words the site's fixtures and results say themselves (sites revamp, w3-results; canvas
 * SiteResults, EditorResults, EmbedCatalogue `<academorix-results>`). Team labels, opponents,
 * competitions and venues are the academy's own words. Never a player's name. Arabic and Russian
 * are drafts for the owner's native read. `{name}`-style placeholders are filled with `fill`
 * (lib/strings/frame.ts).
 */
export interface ResultsStrings {
  eyebrow: string;
  /** The compact list's eyebrow (a results section that is not the page's first). */
  compactEyebrow: string;
  /** The page's heading when the academy wrote none. */
  title: string;
  /** "League matches for {count} of our teams. Team names and scores only: we never name players." */
  lead: string;
  /** The same with one team. */
  leadOne: string;
  breadcrumb: string;
  home: string;
  team: string;
  allTeams: string;
  /** "4 teams" */
  teams: string;
  teamOne: string;
  nextFixtures: string;
  recentResults: string;
  /** "The last five matches. Older results stay in each team's season below." */
  recentLead: string;
  /** The heading of one team's played matches (a team chosen in the filter). */
  seasonSoFar: string;
  /** "{home} v {away}" */
  versus: string;
  /** "{competition}, round {round}" */
  round: string;
  /** "Home at {venue}" */
  homeAt: string;
  awayAt: string;
  home1: string;
  away1: string;
  /** "Kick-off 09:00" */
  kickOff: string;
  directions: string;
  /** "to {place}" (screen readers, after "Directions") */
  directionsTo: string;
  /** "{a} {x}, {b} {y}" */
  scoreLabel: string;
  state: { next: string; played: string; postponed: string };
  outcome: { won: string; drew: string; lost: string };
  hiddenUnderNine: string;
  hiddenTeam: string;
  scoresHidden: string;
  /** "Season {season}" */
  season: string;
  ourTeams: string;
  /** "Played {played} · won {won} · drew {drew} · lost {lost}": parts with nothing are left out. */
  played: string;
  won: string;
  drew: string;
  lost: string;
  /** Scores hidden: "Played 4 festivals", "Played 1 match". */
  playedCount: Record<"match" | "matches" | "festival" | "festivals" | "event" | "events", string>;
  note: string;
  /** No team to show (none chosen, or none of them shown by the academy). */
  none: string;
  noNext: string;
  /** "No results in the last {weeks} weeks." */
  noRecent: string;
  /** Widget: "Sat 21 Nov · against Creek Juniors". */
  against: string;
  /** Widget: "3 to 1" (screen readers). */
  scoreTo: string;
  scoreHidden: string;
  widgetNote: string;
  widgetTitle: string;
  widgetSeeAll: string;
  /** Small numbers in words ("four of our teams", "The last five matches"); index = number. */
  numbers: readonly string[];
}

export const RESULTS: Record<SiteLocale, ResultsStrings> = {
  en: {
    eyebrow: "Fixtures and results",
    compactEyebrow: "Results",
    title: "Fixtures and results",
    lead: "League matches for {count} of our teams. Team names and scores only: we never name players.",
    leadOne:
      "League matches for one of our teams. Team names and scores only: we never name players.",
    breadcrumb: "Breadcrumb",
    home: "Home",
    team: "Team",
    allTeams: "All teams",
    teams: "{count} teams",
    teamOne: "1 team",
    nextFixtures: "Next fixtures",
    recentResults: "Recent results",
    recentLead: "The last {count} matches. Older results stay in each team's season below.",
    seasonSoFar: "Season so far",
    versus: "{home} v {away}",
    round: "{competition}, round {round}",
    homeAt: "Home at {venue}",
    awayAt: "Away at {venue}",
    home1: "Home",
    away1: "Away",
    kickOff: "Kick-off {time}",
    directions: "Directions",
    directionsTo: "to {place}",
    scoreLabel: "{a} {x}, {b} {y}",
    state: { next: "Next", played: "Played", postponed: "Postponed" },
    outcome: { won: "Won", drew: "Drew", lost: "Lost" },
    hiddenUnderNine: "Scores aren't shown for under 9 teams",
    hiddenTeam: "Scores aren't shown for this team",
    scoresHidden: "Scores hidden",
    season: "Season {season}",
    ourTeams: "Our teams this season",
    played: "Played {count}",
    won: "won {count}",
    drew: "drew {count}",
    lost: "lost {count}",
    playedCount: {
      match: "Played 1 match",
      matches: "Played {count} matches",
      festival: "Played 1 festival",
      festivals: "Played {count} festivals",
      event: "Played 1 event",
      events: "Played {count} events",
    },
    note: "Times can change with the weather or the league. We post changes here and tell families in the app.",
    none: "No matches to show yet.",
    noNext: "No fixtures in the coming weeks.",
    noRecent: "No results in the last {weeks} weeks.",
    against: "against {opponent}",
    scoreTo: "{x} to {y}",
    scoreHidden: "Score hidden",
    widgetNote: "Scores are not shown for groups under 9.",
    widgetTitle: "Fixtures and results",
    widgetSeeAll: "All fixtures and results on our website",
    numbers: [
      "no",
      "one",
      "two",
      "three",
      "four",
      "five",
      "six",
      "seven",
      "eight",
      "nine",
      "ten",
      "eleven",
      "twelve",
    ],
  },
  ar: {
    eyebrow: "المباريات والنتائج",
    compactEyebrow: "النتائج",
    title: "المباريات والنتائج",
    lead: "مباريات الدوري لـ {count} من فرقنا. أسماء الفرق والنتائج فقط: لا نذكر أسماء اللاعبين أبدًا.",
    leadOne:
      "مباريات الدوري لفريق واحد من فرقنا. أسماء الفرق والنتائج فقط: لا نذكر أسماء اللاعبين أبدًا.",
    breadcrumb: "مسار التنقل",
    home: "الرئيسية",
    team: "الفريق",
    allTeams: "كل الفرق",
    teams: "{count} فرق",
    teamOne: "فريق واحد",
    nextFixtures: "المباريات القادمة",
    recentResults: "أحدث النتائج",
    recentLead: "آخر {count} مباريات. النتائج الأقدم موجودة في موسم كل فريق أدناه.",
    seasonSoFar: "الموسم حتى الآن",
    versus: "{home} ضد {away}",
    round: "{competition}، الجولة {round}",
    homeAt: "على أرضنا في {venue}",
    awayAt: "خارج أرضنا في {venue}",
    home1: "على أرضنا",
    away1: "خارج أرضنا",
    kickOff: "البداية {time}",
    directions: "الاتجاهات",
    directionsTo: "إلى {place}",
    scoreLabel: "{a} {x}، {b} {y}",
    state: { next: "القادمة", played: "لُعبت", postponed: "مؤجلة" },
    outcome: { won: "فوز", drew: "تعادل", lost: "خسارة" },
    hiddenUnderNine: "لا تظهر النتائج لفرق تحت 9 سنوات",
    hiddenTeam: "لا تظهر النتائج لهذا الفريق",
    scoresHidden: "النتائج مخفية",
    season: "موسم {season}",
    ourTeams: "فرقنا هذا الموسم",
    played: "لعب {count}",
    won: "فاز {count}",
    drew: "تعادل {count}",
    lost: "خسر {count}",
    playedCount: {
      match: "لعب مباراة واحدة",
      matches: "لعب {count} مباريات",
      festival: "شارك في مهرجان واحد",
      festivals: "شارك في {count} مهرجانات",
      event: "شارك في فعالية واحدة",
      events: "شارك في {count} فعاليات",
    },
    note: "قد تتغير المواعيد بسبب الطقس أو الدوري. ننشر التغييرات هنا ونبلغ العائلات في التطبيق.",
    none: "لا توجد مباريات لعرضها بعد.",
    noNext: "لا توجد مباريات في الأسابيع القادمة.",
    noRecent: "لا توجد نتائج في آخر {weeks} أسابيع.",
    against: "ضد {opponent}",
    scoreTo: "{x} مقابل {y}",
    scoreHidden: "النتيجة مخفية",
    widgetNote: "لا تظهر النتائج للمجموعات تحت 9 سنوات.",
    widgetTitle: "المباريات والنتائج",
    widgetSeeAll: "كل المباريات والنتائج على موقعنا",
    numbers: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
  },
  ru: {
    eyebrow: "Матчи и результаты",
    compactEyebrow: "Результаты",
    title: "Матчи и результаты",
    lead: "Матчи лиги для наших команд: {count}. Только названия команд и счёт: мы никогда не называем игроков.",
    leadOne:
      "Матчи лиги для одной из наших команд. Только названия команд и счёт: мы никогда не называем игроков.",
    breadcrumb: "Навигационная цепочка",
    home: "Главная",
    team: "Команда",
    allTeams: "Все команды",
    teams: "Команд: {count}",
    teamOne: "1 команда",
    nextFixtures: "Ближайшие матчи",
    recentResults: "Последние результаты",
    recentLead:
      "Последние матчи: {count}. Более ранние результаты есть в сезоне каждой команды ниже.",
    seasonSoFar: "Сезон на сегодня",
    versus: "{home} — {away}",
    round: "{competition}, тур {round}",
    homeAt: "Дома, {venue}",
    awayAt: "В гостях, {venue}",
    home1: "Дома",
    away1: "В гостях",
    kickOff: "Начало в {time}",
    directions: "Как добраться",
    directionsTo: "до места: {place}",
    scoreLabel: "{a} {x}, {b} {y}",
    state: { next: "Скоро", played: "Сыгран", postponed: "Перенесён" },
    outcome: { won: "Победа", drew: "Ничья", lost: "Поражение" },
    hiddenUnderNine: "Счёт не показывается для команд до 9 лет",
    hiddenTeam: "Счёт для этой команды не показывается",
    scoresHidden: "Счёт скрыт",
    season: "Сезон {season}",
    ourTeams: "Наши команды в этом сезоне",
    played: "Сыграно {count}",
    won: "побед {count}",
    drew: "ничьих {count}",
    lost: "поражений {count}",
    playedCount: {
      match: "Сыгран 1 матч",
      matches: "Сыграно матчей: {count}",
      festival: "Сыгран 1 фестиваль",
      festivals: "Сыграно фестивалей: {count}",
      event: "Сыграно 1 соревнование",
      events: "Сыграно соревнований: {count}",
    },
    note: "Время может измениться из-за погоды или решения лиги. Мы публикуем изменения здесь и сообщаем семьям в приложении.",
    none: "Пока нет матчей для показа.",
    noNext: "В ближайшие недели матчей нет.",
    noRecent: "За последние недели результатов нет ({weeks}).",
    against: "против {opponent}",
    scoreTo: "{x} : {y}",
    scoreHidden: "Счёт скрыт",
    widgetNote: "Счёт не показывается для групп до 9 лет.",
    widgetTitle: "Матчи и результаты",
    widgetSeeAll: "Все матчи и результаты на нашем сайте",
    numbers: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
  },
};
