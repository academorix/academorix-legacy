import type { NotificationCategory, NotificationChannel } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  Bell,
  CalendarClock,
  CalendarCheck,
  ClipboardCheck,
  CreditCard,
  FileText,
  Megaphone,
  MessageCircle,
  Lightbulb,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCheck,
  type LucideIcon,
} from "lucide-react-native";

export const CATEGORY_ICON: Record<NotificationCategory, LucideIcon> = {
  schedule: CalendarClock,
  rsvp: CalendarCheck,
  attendance: UserCheck,
  progress: TrendingUp,
  payments: CreditCard,
  announcements: Megaphone,
  documents: FileText,
  messages: MessageCircle,
  safeguarding: ShieldCheck,
  account: ClipboardCheck,
  tips: Lightbulb,
  marketing: Sparkles,
};

/** Short labels (catalog keys) for filter chips. */
export const CATEGORY_SHORT: Record<NotificationCategory, AcademorixMessageKey> = {
  schedule: "mobile.notifications.categoryShort.schedule",
  rsvp: "mobile.notifications.categoryShort.rsvp",
  attendance: "mobile.notifications.categoryShort.attendance",
  progress: "mobile.notifications.categoryShort.progress",
  payments: "mobile.notifications.categoryShort.payments",
  announcements: "mobile.notifications.categoryShort.announcements",
  documents: "mobile.notifications.categoryShort.documents",
  messages: "mobile.notifications.categoryShort.messages",
  safeguarding: "mobile.notifications.categoryShort.safeguarding",
  account: "mobile.notifications.categoryShort.account",
  tips: "mobile.notifications.categoryShort.tips",
  marketing: "mobile.notifications.categoryShort.marketing",
};

export const CHANNEL_SHORT: Record<NotificationChannel, AcademorixMessageKey> = {
  in_app: "mobile.notifications.channelShort.in_app",
  push: "mobile.notifications.channelShort.push",
  email: "mobile.notifications.channelShort.email",
  sms: "mobile.notifications.channelShort.sms",
  whatsapp: "mobile.notifications.channelShort.whatsapp",
};

export const FallbackIcon = Bell;
