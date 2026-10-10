import { shareRoute } from "@/components/share/share-route";

const route = shareRoute("ru");
export const generateMetadata = route.generateMetadata;
export default route.Page;
