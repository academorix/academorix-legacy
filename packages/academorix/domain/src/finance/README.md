# Finance operations

Expenses and payroll on top of the commerce ledger, all in integer minor units: the expense
lifecycle (submitted, approved or rejected, paid), budgets per branch, category and month, payroll,
the till, the ledger journal export for accountants, the profit and loss, and locally generated
payroll export files (a generic bank CSV and a WPS-style file). `ids.ts` declares the module's
public ids locally and `permissions.ts` its permission keys and the console roles that hold them (pinned by a test in `@academorix/iam`). Nothing here touches the network.
