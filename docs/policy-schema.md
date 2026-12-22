# Policy schema

See `peffle.policy.json` and `DEFAULT_POLICY_EXAMPLE` in the package.

Evaluation order:

1. Kill switch (agent or ancestor killed)
2. First matching action rule
3. Budget rules
4. Default when no action rule matched

Redemption (`guard` with `approval`) skips action rules and re-checks kill switch + budgets only.

Budget rules may include optional `match.action` (glob) so caps apply only to matching actions (e.g. `send_email` daily limit without blocking invoices).

## Requests without an amount

When a budget rule applies to a request and the request has no `amount`, `guard()` denies it with `AmountRequiredError` (code `AMOUNT_REQUIRED`). Before this, a missing amount counted as 0, so an action could run without limit under a budget.

A budget with no `match.action` applies to every action, so every guarded action then needs an amount. Scope money budgets to the actions that spend, for example `"match": { "action": "charge_*" }`, so actions such as `send_email` need none.

To keep the old behaviour, set:

```json
"defaults": { "onNoMatchingRule": "deny", "onMissingAmount": "treat_as_zero" }
```
