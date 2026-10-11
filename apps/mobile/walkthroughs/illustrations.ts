import {
  Bell,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  CreditCard,
  Eye,
  FileSignature,
  Flag,
  Home,
  LayoutDashboard,
  ListChecks,
  MapPin,
  Newspaper,
  Receipt,
  ShieldCheck,
  Target,
  TrendingUp,
  Trophy,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react-native";

/*
 * Story illustrations (spec 053, decision O7): a picture per slide, resolved from the story's
 * Illustration Ref (`<story id>.<slide n>`) only when the story opens. Never a URL or a stock
 * photo — a plain icon on a tinted tile that follows the theme in light and dark.
 */
const BY_STORY: Record<string, readonly LucideIcon[]> = {
  "mobile.coach.today": [CalendarDays, MapPin, ShieldCheck, ClipboardCheck],
  "mobile.coach.roster": [Users, UserRound, Users],
  "mobile.coach.plans": [LayoutDashboard, CalendarCheck, LayoutDashboard],
  "mobile.coach.me": [UserRound, Bell, ListChecks],
  "mobile.family.home": [Home, Receipt, ShieldCheck, UserRound],
  "mobile.family.schedule": [CalendarDays, Flag, CalendarCheck],
  "mobile.family.progress": [TrendingUp, Trophy, Target],
  "mobile.family.payments": [Receipt, CreditCard, Receipt],
  "mobile.family.family": [Users, FileSignature, Eye],
  "mobile.athlete.home": [CalendarDays, Newspaper, CalendarCheck],
  "mobile.athlete.schedule": [CalendarDays, Bell, CalendarCheck],
  "mobile.athlete.progress": [UserRound, TrendingUp, Trophy],
  "mobile.athlete.goals": [Target, ListChecks, Flag],
  "mobile.athlete.me": [UserRound, Bell, ListChecks],
};

export function illustrationFor(ref: string): LucideIcon {
  const dot = ref.lastIndexOf(".");
  const icons = BY_STORY[ref.slice(0, dot)];
  return icons?.[Number(ref.slice(dot + 1)) - 1] ?? Home;
}
