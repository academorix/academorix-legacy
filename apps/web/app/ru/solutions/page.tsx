import { pageRoute } from "@/components/marketing/page-route";

const route = pageRoute("solutions", "ru");
export const generateMetadata = route.generateMetadata;
export default route.Page;
