import {
  Eye,
  FileSignature,
  MapPin,
  Newspaper,
  Target,
  type LucideIcon,
} from "lucide-react-native";

import type { StandInIcon } from "./story-art";

export { illustrationFor, type StoryArt } from "./story-art";

/** The icon drawn for a subject the brand set has no illustration for yet. */
export const STAND_IN_ICONS: Record<StandInIcon, LucideIcon> = {
  venue: MapPin,
  goal: Target,
  "signed-document": FileSignature,
  "access-log": Eye,
  "news-feed": Newspaper,
};
