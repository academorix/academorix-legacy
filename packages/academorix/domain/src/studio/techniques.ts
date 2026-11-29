/**
 * Martial arts don't use a field either: a class is built from technique sequences
 * (combinations / kata segments) — ordered steps with stance, side, reps and a cue.
 */
import { z } from "../core/zod";

export const TECHNIQUE_KINDS = [
  "strike",
  "kick",
  "block",
  "stance",
  "movement",
  "throw",
  "kata",
] as const;
export type TechniqueKind = (typeof TECHNIQUE_KINDS)[number];

export interface Technique {
  key: string;
  name: string;
  kind: TechniqueKind;
}

/** A starter vocabulary (karate). Coaches may type any technique; these are suggestions. */
export const TECHNIQUES: readonly Technique[] = [
  { key: "kizami-zuki", name: "Kizami-zuki (jab)", kind: "strike" },
  { key: "gyaku-zuki", name: "Gyaku-zuki (reverse punch)", kind: "strike" },
  { key: "oi-zuki", name: "Oi-zuki (lunge punch)", kind: "strike" },
  { key: "uraken", name: "Uraken (back fist)", kind: "strike" },
  { key: "shuto-uchi", name: "Shuto-uchi (knife hand)", kind: "strike" },
  { key: "mae-geri", name: "Mae-geri (front kick)", kind: "kick" },
  { key: "mawashi-geri", name: "Mawashi-geri (roundhouse)", kind: "kick" },
  { key: "yoko-geri", name: "Yoko-geri (side kick)", kind: "kick" },
  { key: "ushiro-geri", name: "Ushiro-geri (back kick)", kind: "kick" },
  { key: "age-uke", name: "Age-uke (rising block)", kind: "block" },
  { key: "gedan-barai", name: "Gedan-barai (down block)", kind: "block" },
  { key: "soto-uke", name: "Soto-uke (outside block)", kind: "block" },
  { key: "uchi-uke", name: "Uchi-uke (inside block)", kind: "block" },
  { key: "zenkutsu-dachi", name: "Zenkutsu-dachi (front stance)", kind: "stance" },
  { key: "kokutsu-dachi", name: "Kokutsu-dachi (back stance)", kind: "stance" },
  { key: "kiba-dachi", name: "Kiba-dachi (horse stance)", kind: "stance" },
  { key: "tsugi-ashi", name: "Tsugi-ashi (step-in)", kind: "movement" },
  { key: "tai-sabaki", name: "Tai-sabaki (body shift)", kind: "movement" },
  { key: "heian-shodan", name: "Heian Shodan", kind: "kata" },
];

export const TechniqueStepSchema = z.object({
  id: z.string().check(z.minLength(1)),
  technique: z.string().check(z.minLength(1), z.maxLength(60)),
  stance: z.nullable(z.string().check(z.maxLength(40))),
  side: z.nullable(z.enum(["left", "right", "both"])),
  reps: z.number().check(z.int(), z.gte(1), z.lte(200)),
  /** Hold/work time for timed steps, seconds. */
  durationSec: z.nullable(z.number().check(z.int(), z.gte(0), z.lte(600))),
  cue: z.nullable(z.string().check(z.maxLength(140))),
});
export type TechniqueStep = z.output<typeof TechniqueStepSchema>;

export const TechniqueSequenceSchema = z.object({
  title: z.string().check(z.minLength(1), z.maxLength(80)),
  /** Minimum grade this is taught at, as the sport's belt label. */
  beltLevel: z.nullable(z.string().check(z.maxLength(40))),
  /** Seconds per rep when a step isn't timed. */
  tempoSec: z.number().check(z.gte(0.5), z.lte(30)),
  steps: z.array(TechniqueStepSchema).check(z.maxLength(60)),
});
export type TechniqueSequence = z.output<typeof TechniqueSequenceSchema>;

/** Seconds a sequence takes, one pass. */
export function sequenceSeconds(seq: TechniqueSequence): number {
  return Math.round(
    seq.steps.reduce(
      (sum, s) => sum + (s.durationSec ?? s.reps * seq.tempoSec) * (s.side === "both" ? 2 : 1),
      0,
    ),
  );
}

export const techniqueName = (key: string) => TECHNIQUES.find((t) => t.key === key)?.name ?? key;
