import { ApprovalBody } from "./card-approval";
import { mountCard } from "./mount";

/* The approval preview's bundle entry (ACA-2727, scripts/mcp-apps.mjs). */
mountCard("approval", ApprovalBody);
