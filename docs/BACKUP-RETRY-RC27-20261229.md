# RC27: OneSync encrypted download retry and diagnosis (2026-12-29)

Base: main 350862dd969705ee7d53afe58aabb9bcdc8e4034 (RC26).
Observed: "review" on 12/28–29; missing matching downloads in supplied screenshots.
RC26 blocked every second attempt for a JST date, including failures before dispatch.
The historical direct cause cannot be reconstructed; do not mark those dates saved.

- Reclaim only a new download journal with status review, ticket exactly null,
  attempt 1, an allowlisted pre-record phase/reason, and a valid same-JST-day
  failure time at least 10 minutes ago. Atomic IndexedDB readwrite claim sets attempt 2.
- Retry only transient snapshot reads (including auth/App Check/HTTP), stale snapshot,
  or encryption failure before archive verification. Invalid data, missing ETag,
  size limit, verification mismatch, interrupted/claimed, old records, ticketed
  records, ambiguous download/finish and direct-folder mode are not retried.
- Recheck session, visibility, online scheduling and opt-in. No past-date replay.
- Fixed, non-sensitive diagnosis categories and attempt count in status/history;
  no raw exceptions, URLs, data, key or ticket in history. No IndexedDB version
  upgrade or migration; old records stay unchanged. No changes to crypto format,
  recovery code, key, filename, verification, cloud transport, auth, or Firebase.
- Download-requested is not a verified local save or OneDrive arrival. The
  OneDrive sync and physical Android save still require separate observation.
- Source and staging regression: synthetic only; native IndexedDB race and
  cooldown, bounded retry, ambiguous dispatch, metadata sanitization; runtime
  online/visibility guard; source/staging shell integrity.
- Deployment: staging only until explicit production approval.
