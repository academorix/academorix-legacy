import { Service } from "encore.dev/service";

/**
 * commerce — the one double-entry ledger (balances derived, never stored), invoices with VAT by
 * the scope's business entity, orders, refunds (threshold + four eyes), wallet credit (FIFO by
 * expiry), returns, disputes, resolution cases, discounts, instalment plans, dunning, desk
 * payments, ZATCA invoice data, Stripe PaymentIntents + the signed webhook.
 */
export default new Service("commerce");
