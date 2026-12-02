import { addOnRoute } from "@/src/components/land/sections/addons/route";

/** The sixteen add-on pages: `/pricing/add-ons/payroll-wps`, `/pricing/add-ons/own-domain`, … */
const route = addOnRoute();
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
