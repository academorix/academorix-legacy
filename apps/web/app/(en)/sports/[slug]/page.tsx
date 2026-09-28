import { sportRoute } from "@/components/marketing/routes/sport-route";

const route = sportRoute("en");
export const dynamicParams = false;
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
