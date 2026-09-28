import type { NotificationCategory, NotificationChannel } from "@academorix/domain";
import {
  Bell,
  CalendarClock,
  CalendarCheck,
  ClipboardCheck,
  CreditCard,
  FileText,
  Megaphone,
  MessageCircle,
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
  marketing: Sparkles,
};

/** Short labels for filter chips. */
export const CATEGORY_SHORT: Record<NotificationCategory, string> = {
  schedule: "Schedule",
  rsvp: "RSVP",
  attendance: "Attendance",
  progress: "Progress",
  payments: "Payments",
  announcements: "News",
  documents: "Documents",
  messages: "Messages",
  safeguarding: "Safety",
  account: "Security",
  marketing: "Offers",
};

export const CHANNEL_SHORT: Record<NotificationChannel, string> = {
  in_app: "In-app",
  push: "Push",
  email: "Email",
  sms: "SMS",
  whatsapp: "WhatsApp",
};

export const FallbackIcon = Bell;
