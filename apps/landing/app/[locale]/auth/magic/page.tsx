import { magicLinkRoute } from "@/components/auth/magic-link-route";

const route = magicLinkRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
