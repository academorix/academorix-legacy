import { shareRoute } from "@/components/share/share-route";

const route = shareRoute("ar");
export const generateMetadata = route.generateMetadata;
export default route.Page;
