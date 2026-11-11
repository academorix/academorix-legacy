/*
 * The emoji the community picker offers (ADR 0035): a curated list, grouped and searchable by
 * keyword. Data only — each surface composes its own picker from HeroUI components. A reaction
 * may be any single emoji (`validateCommunityReaction`); this list is what the picker shows.
 */

export interface CommunityEmoji {
  emoji: string;
  /** Lower-case English keywords for search. */
  keywords: readonly string[];
}

export interface CommunityEmojiGroup {
  key: "cheer" | "faces" | "sport" | "awards" | "hands" | "hearts";
  emoji: readonly CommunityEmoji[];
}

/** Shown first, without opening the picker. */
export const COMMUNITY_QUICK_REACTIONS = ["❤️", "👏", "🔥", "😂", "😮", "💪"] as const;

const e = (emoji: string, ...keywords: string[]): CommunityEmoji => ({ emoji, keywords });

export const COMMUNITY_EMOJI_GROUPS: readonly CommunityEmojiGroup[] = [
  {
    key: "cheer",
    emoji: [
      e("👏", "clap", "applause", "well done", "bravo"),
      e("🙌", "hooray", "celebrate", "hands up"),
      e("🔥", "fire", "hot", "amazing"),
      e("💪", "strong", "muscle", "power"),
      e("🎉", "party", "celebrate", "congratulations"),
      e("🥳", "party", "celebrate"),
      e("⭐", "star", "great"),
      e("🌟", "star", "shine", "great"),
      e("✨", "sparkle", "magic"),
      e("💯", "hundred", "perfect", "full marks"),
      e("🚀", "rocket", "fast", "progress"),
      e("⚡", "lightning", "fast", "energy"),
      e("👑", "crown", "king", "queen", "champion"),
      e("🎯", "target", "goal", "accurate"),
    ],
  },
  {
    key: "faces",
    emoji: [
      e("😀", "smile", "happy"),
      e("😁", "grin", "happy"),
      e("😂", "laugh", "funny", "joy"),
      e("🤣", "laugh", "funny", "rolling"),
      e("😊", "smile", "happy", "blush"),
      e("😍", "love", "heart eyes"),
      e("🤩", "wow", "star eyes", "amazing"),
      e("😎", "cool", "sunglasses"),
      e("😮", "wow", "surprised"),
      e("😲", "shocked", "wow"),
      e("🥹", "proud", "touched", "tears"),
      e("😢", "sad", "cry"),
      e("😭", "cry", "sob"),
      e("😅", "phew", "sweat", "relief"),
      e("🤔", "thinking", "hmm"),
      e("😴", "sleepy", "tired"),
      e("🤗", "hug", "thanks"),
      e("😤", "determined", "proud"),
    ],
  },
  {
    key: "sport",
    emoji: [
      e("⚽", "football", "soccer", "ball"),
      e("🏀", "basketball", "ball"),
      e("🏐", "volleyball", "ball"),
      e("🎾", "tennis", "padel", "ball"),
      e("🏈", "american football", "ball"),
      e("🏉", "rugby", "ball"),
      e("🏏", "cricket"),
      e("🏑", "hockey"),
      e("🏓", "table tennis", "ping pong"),
      e("🏸", "badminton"),
      e("🥊", "boxing", "gloves"),
      e("🥋", "martial arts", "karate", "judo", "taekwondo"),
      e("🤸", "gymnastics", "cartwheel"),
      e("🏊", "swimming", "swim"),
      e("🏃", "running", "run", "sprint"),
      e("🚴", "cycling", "bike"),
      e("⛳", "golf"),
      e("🥅", "goal", "net"),
      e("🏟️", "stadium", "match"),
      e("⏱️", "stopwatch", "time", "record"),
      e("📣", "cheer", "megaphone", "announce"),
    ],
  },
  {
    key: "awards",
    emoji: [
      e("🏆", "trophy", "cup", "winner", "champion"),
      e("🥇", "gold", "medal", "first"),
      e("🥈", "silver", "medal", "second"),
      e("🥉", "bronze", "medal", "third"),
      e("🏅", "medal", "award"),
      e("🎖️", "medal", "honour"),
      e("🎓", "graduate", "graduation"),
      e("📈", "progress", "improve", "up"),
    ],
  },
  {
    key: "hands",
    emoji: [
      e("👍", "thumbs up", "like", "yes", "good"),
      e("👌", "ok", "perfect"),
      e("🙏", "thanks", "please", "pray"),
      e("🤝", "handshake", "respect", "team"),
      e("✌️", "peace", "victory"),
      e("🤞", "fingers crossed", "luck"),
      e("👋", "wave", "hello", "bye"),
      e("✊", "fist", "solidarity"),
      e("🫶", "heart hands", "love"),
      e("🫡", "salute", "respect"),
    ],
  },
  {
    key: "hearts",
    emoji: [
      e("❤️", "heart", "love", "red"),
      e("🧡", "heart", "orange"),
      e("💛", "heart", "yellow"),
      e("💚", "heart", "green"),
      e("💙", "heart", "blue"),
      e("💜", "heart", "purple"),
      e("🖤", "heart", "black"),
      e("🤍", "heart", "white"),
      e("💖", "heart", "sparkle"),
      e("💔", "broken heart", "sad"),
    ],
  },
];

/** Emoji whose keywords contain the query; the full list for an empty query. */
export function searchCommunityEmoji(query: string): CommunityEmoji[] {
  const q = query.trim().toLowerCase();
  const all = COMMUNITY_EMOJI_GROUPS.flatMap((g) => g.emoji);
  const seen = new Set<string>();
  return all.filter((x) => {
    if (seen.has(x.emoji)) return false;
    if (q && !x.keywords.some((k) => k.includes(q))) return false;
    seen.add(x.emoji);
    return true;
  });
}
