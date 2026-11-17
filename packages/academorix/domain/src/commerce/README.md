# Commerce

Pure money and entitlement rules for the commerce service: integer-minor-unit arithmetic
(`amounts.ts`, basis points, half-up rounding), the double-entry ledger, orders, refunds, disputes,
memberships, billing cycles, family pricing, the versioned price book, VAT per region, FX for
reporting, saved payment methods, opening balances, and the session-unit (entitlement) ledger with
its lifecycle, exceptions, extras, notices, forecast and plan recommendations. Commerce never sends
anything: it emits typed notification intents. Money is always an integer; nothing here reads the
clock or the network, and the service loads the facts.
