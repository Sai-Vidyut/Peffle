# Changelog

All notable changes to this project will be documented in this file.

## 0.3.0 — 2026-12-22

### Added

- Refused approval redemptions are recorded in the ledger as `denied` events with a `ruleId` of `approval:<error code>` and `metadata.approvalEventId`.
- `peffle verify <cases.json>` fails when a call that must be refused is allowed or refused by a different rule, and when a budget or deny rule is named by no case. Also exported as `verifyPolicy` and `parseVerifyCases`.

## 0.2.0 — 2026-12-22

### Fixed

- Event IDs no longer contain the text `undefined` (`newEventId()` read past its random buffer).
- `peffle/mcp` now shares one copy of core with `peffle` (tsup code splitting). Before, each entry bundled its own error classes, so `guardTool()` used with `createPeffle` from `peffle` rethrew approval and budget errors instead of returning MCP error results, and approval redemption could not read the token.
- MCP approvals are bound to the tool arguments, so an approval for one call cannot be redeemed with different arguments.

### Changed (breaking)

- A request with no `amount` is denied with `AmountRequiredError` when a budget rule applies to it, instead of counting as 0. Set `defaults.onMissingAmount` to `"treat_as_zero"` to keep the old behaviour.

### Added

- `ActionRequest.approvalBinding`, `defaults.onMissingAmount`, `AmountRequiredError`.
- Tests that load the built ESM and CJS bundles; `npm test` now builds first.

## 0.1.1 — 2026-09-19

### Changed

- README and npm metadata lead with the spend-cap value proposition and a copy-pasteable blocked-spend example.

### Added

- `examples/blocked-spend.ts` (`npm run example`) — agent charges $8, then $5, daily $10 cap blocks it.
- `npm run pulse` — npm downloads + GitHub stars/forks/issues.

## 0.1.0 — 2026-03-21

### Added

- Core SDK: `createPeffle`, `checkPolicy`, `guard`, kill switch, ledger query.
- Single-use approval binding with fingerprinted redemption (`GuardApproval`).
- SQLite ledger (`better-sqlite3`) with WAL and busy timeout.
- CLI: `init`, `status`, `ledger`, `pending`, `approve`, `deny`, `kill`, `revive`.
- MCP adapter (`peffle/mcp`): `guardTool`.
- Example MCP email agent under `examples/mcp-email-agent`.
