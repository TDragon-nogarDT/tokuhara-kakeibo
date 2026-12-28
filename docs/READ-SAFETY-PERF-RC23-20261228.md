# RC23 — read safety and bounded report reads (candidate)
- Based on production RC22, main e358be8913c065390997ff312d190f4e099c5ff4. Related audit: issue #71.
- Fail closed on a missing, malformed, or rejected master read; do not substitute the built-in default values. Cached master/selected record can be displayed read-only; reconnect and reload before editing. A master-read error offers a retry.
- Financial mutation handlers check loaded month, current UID, online status, master proof and write baseline. Existing CAS, generation, lock, backup, and restore protections remain.
- Initial master, selected month and legacy initialization marker reads start together; legacy initialization is never performed on an unverified master.
- History reads use waves of up to four requests; the selected joint record is reused, and incomplete historical results are explicitly indicated. Annual personal and previous-year reports read at most two months simultaneously. Report-only reads cannot overwrite edit baselines or local caches.
- Calendar month list refreshes on focus, visibility change and every minute without changing the selected month or draft.
- No data migration, new external service, PDF ingestion change or production deployment. Local synthetic acceptance uses invented data only. Device/network performance still needs verification.
- Local illustrative fixed-delay test: 25 reads at 15 ms simulated delay, about 380 ms serial vs 107 ms bounded. This is not a measurement of production app startup or speed.
- Release gate: source/staging suite + browser CI, separate staging publication; production only after explicit owner approval.
