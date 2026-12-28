# RE-04/05 · Fuel Observations & EEA Consumption Handoff

- **Base:** `feat/re-03-truck-routing` (`e9bcd52`, stacked on PR #61)
- **Delivered:** `packages/routing/src/re04-fuel-eea.ts` + `apps/api/test/re04-05-fuel-eea.unit.test.ts`.
  - Strict scoped fuel selector (`STATION > DISTRICT > PROVINCE > CORRIDOR > COUNTRY`) with unit/auth/digest/staleness/FX/outlier guards and multi-provider conflict detection.
  - EEA HDV/LDV validator preventing `GROUP_AVERAGE` → `MEASURED_MODEL` promotion and quarantining missing licenses/digests.
  - Full-to-full refueling calibration rejecting partial fills, fuel-grade mismatch, duplicates, and odometer resets.
  - Optional 3-independent-publisher unconfirmed fuel-change notice with syndication deduplication.
- **Remaining External Blockers:** Live commercial API/source authorization for Petrol Ofisi, TPPD, Aytemiz, OpenVan, and full EEA raw dictionary import; Turkish UI exposure for new scoped badges remains pending API wiring.
