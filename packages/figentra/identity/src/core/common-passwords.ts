/*
 * The common-password deny-list of the Platform Minimum (spec 044, Requirement 5.1).
 *
 * Only entries of 8+ characters are kept: anything shorter is already refused by the minimum
 * length, so it would never be consulted. The entries are the long tail of the widely published
 * "most common passwords" lists (keyboard walks, digit runs, names + years, sports, "welcome",
 * "password" variants) plus context words for a sports academy. NIST SP 800-63B §3.1.1.2 also asks
 * for service-specific words (the product's own name): the product adds those at start-up with
 * `addCommonPasswords()`, so this file names no product. Matching is case-insensitive and exact;
 * the Breached-Password Check catches the rest of the public corpus.
 */
const LIST = `
password password1 password12 password123 password1234 password! passw0rd p@ssw0rd p@ssword
pa55word pa$$word passwort motdepasse contrasena senha123 wachtwoord salasana
12345678 123456789 1234567890 12345678910 0123456789 987654321 9876543210 87654321
11111111 111111111 1111111111 00000000 000000000 0000000000 22222222 33333333 44444444
55555555 66666666 77777777 88888888 99999999 12121212 11223344 12341234 12344321 13131313
69696969 112233445566 123123123 123321123 147258369 159753159 1q2w3e4r 1q2w3e4r5t 1q2w3e4r5t6y
1qaz2wsx 1qaz2wsx3edc 2wsx3edc zaq12wsx zaq1zaq1 q1w2e3r4 q1w2e3r4t5 a1b2c3d4 abcd1234
abc12345 abcdefgh abcdefg1 asdf1234 asdfasdf asdfghjk asdfghjkl qwer1234 qwerasdf qwertyui
qwertyuiop qwerty12 qwerty123 qwerty1234 qwertyu1 azertyuiop qazwsxedc qweasdzxc zxcvbnm1
zxcvbnm123 zxcvbnmm 1234qwer 123qweasd 123qwe123 qwe123qwe 1234abcd 12345qwert 123456789a
123456abc 12345abc 1234567a 1234567q a12345678 aa123456 aaaaaaaa abc123456 q1234567 qq123456
iloveyou iloveyou1 iloveyou2 iloveu123 loveyou1 lovelove lovely123 sweetheart sweetie1
princess princess1 sunshine sunshine1 starwars starwars1 football football1 baseball
baseball1 basketball soccer123 hockey123 volleyball tennis123 swimming cricket1 liverpool
liverpool1 chelsea1 arsenal1 manchester manutd99 barcelona realmadrid juventus milan123
superman superman1 batman123 spiderman ironman1 pokemon1 pokemon123 naruto123 minecraft
fortnite letmein1 letmein123 welcome1 welcome12 welcome123 welcome2024 welcome2025 welcome2026
trustno1 whatever whatever1 computer computer1 internet michael1 jennifer jessica1 jordan23
michelle danielle samantha ashley123 charlie1 charlie123 thomas123 shadow12 shadow123 master12
master123 monkey123 dragon12 dragon123 freedom1 mustang1 maverick matrix123 corvette ferrari1
mercedes chocolate chocolate1 butterfly butterfly1 flower123 rainbow1 cookie123 pepper123
summer2024 summer2025 summer2026 winter2024 winter2025 winter2026 spring2025 autumn2025
january1 december1 november1 october1 september august12 midnight midnight1 starlight
anything nothing1 secret12 secret123 mysecret changeme changeme1 changeme123 default1
administrator admin123 admin1234 admin12345 adminadmin administrator1 root1234 rootroot
test1234 test12345 testtest tester123 guest123 user1234 username password0 login123
hello123 hello1234 helloworld hellokitty goodluck goodbye1 football12 blink182 metallica
slipknot nirvana1 eminem123 justinbieber onedirection beyonce1 rockstar rockyou1 ronaldo7
cristiano messi10 neymar11 zinedine mohamed1 mohammed mohammed1 ahmed123 ali12345 omar1234
bismillah allahakbar alhamdulillah mashallah inshallah 786786786 pakistan1 india123 dubai123
riyadh123 bahrain1 kuwait123 qatar123 cairo123 jeddah123 abudhabi emirates1
academy1 academy123 coach123 coaching player123 training1
trainer1 football2024 football2025 soccer12 goalkeeper striker9 champion champions champion1
winner123 teamwork1 parents1 family123 children kids1234 school123 student1 teacher1
`;

/** The deny-list, lower-cased. */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  LIST.split(/\s+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 8),
);

const productWords = new Set<string>();

/**
 * Adds a product's own words (its name and obvious variants) to the deny-list. Call it once
 * where the process or the app starts, before any password is checked; calling it again with
 * the same words changes nothing.
 */
export function addCommonPasswords(words: readonly string[]): void {
  for (const w of words) {
    const v = w.trim().toLowerCase();
    if (v) productWords.add(v);
  }
}

/** Whether `candidate` is on the deny-list (case-insensitive, surrounding spaces ignored). */
export function isCommonPassword(candidate: string): boolean {
  const v = candidate.trim().toLowerCase();
  return COMMON_PASSWORDS.has(v) || productWords.has(v);
}
