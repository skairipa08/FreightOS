# RE-06 · Dispatch Repricing & Feasible Insertion Handoff

- **Base:** `feat/re-04-05-fuel-eea` (`fbf5540`, stacked on PR #62)
- **Delivered:** `packages/matching/src/re06-dispatch-repricing.ts` + `apps/api/test/re06-dispatch-repricing.unit.test.ts`.
  - Pure Decimal-accurate original-vs-proposed repricing under identical frozen assumptions (`snapshotId`, date, currency, fuel, driver rate, FX digest, toll tariff version).
  - Enforces capacity/pallets, cold-chain, equipment, time windows, shift/rest limits, duplicate order IDs, and missing road/toll evidence.
  - Original plan remains immutable; operator approval required (`autoDispatchPerformed: false`).
  - Non-comparable plans return `null` deltas and explicit disclaimer (`BEST_AMONG_EVALUATED_CANDIDATES_NOT_GLOBAL_OPTIMUM`).
- **Remaining Gaps:** UI side-by-side comparison screen inside `manifest-planner.tsx` and Excel/CSV upload adapter wiring remain pending.
