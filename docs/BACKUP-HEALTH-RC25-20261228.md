# BACKUP-HEALTH-RC25 (2026-12-28)

## Scope
- Existing opt-in local automatic backup only: in direct-folder mode, after the app is visible and the current JST day's verified backup is recorded, verify the exact recorded file again at most once per app document / user scope / day (newly written and already verified backups need no extra read).
- Existing read permission is queried, never requested automatically. No directory enumeration, decryption, additional snapshot, write, deletion, automatic repair, auto-resume, or change of notification/backup options. Missing/mismatching files produce a health message. Unavailable permission is not reported as checksum failure. Manual exact-file verification remains available.
- Previously paused or download/OneSync-assisted modes remain unchanged, apart from warning on future/invalid download date records. Local verification does not establish whether OneDrive cloud sync completed.
- Read-only daily quality monitor at 06:23 JST (21:23 UTC previous day), plus manual dispatch, runs on standard GitHub-hosted Ubuntu runners for this public repository. It verifies the reviewed static allowlist (24 files and root index) against current main, and executes synthetic backup, recovery, and integrity tests. No real household/backup files, cloud database, notification settings, credentials, paid runners, artifacts or external monitoring service.
- PR validation also compares actual production static bytes with the pinned published base. A concurrent main change may make a failed comparison inconclusive; subsequent runs retry against the new release. GitHub schedules may be delayed and public-repository schedules can be disabled after 60 days of inactivity. Workflow failure visibility is GitHub Actions; delivery of personal notifications depends on existing settings and is not guaranteed.
- Daily scheduled workflow is not activated until approved production merge to main. No changes to production or actual household data during staging. No PDF import work.

## Verification
- Source and staging regression suites, synthetic missing/mismatch/permission/scope/paused/fresh-write tests, monitor hash/size/redirect/retry/concurrency tests.
- GitHub PR and staging deployment checks recorded in the PR after completion. Actual device folder permissions and OneDrive cloud arrival deliberately not exercised.
