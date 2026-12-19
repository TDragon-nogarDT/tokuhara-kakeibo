# OneDrive zero-extra-cost integration RC1 — 2026-12-19

Draft integration only. No production or staging deployment, no real household data used in tests.

- Existing 「データ管理」 dialog adds a OneDrive tab. Manual JSON backup and restore remain unchanged.
- The user explicitly stores and re-enters the recovery code, selects the dedicated Tokuhara-Kakeibo-Backup folder, and opts in. The existing OneSync folder pair must be reconfigured by the user to this dedicated folder with upload-only and restrictive name filtering; no charge or upgrade required if the encrypted file meets the chosen 10,000,000-byte cap.
- Active authenticated visible app only; online, no background promise after closure. Check after start, visibility/network changes and every minute; one attempted slot per JST day, per browser profile/environment/UID. Do not duplicate on ambiguous failure. Different devices may separately create distinct encrypted backups; no global coordination.
- The app format is v2, authenticated encrypted scope (environment and UID) and snapshot; the earlier synthetic v1 never accepted by the app. Recovery requires matching environment/account and the separately preserved recovery code. No plaintext recovery code storage. The app may retain nonextractable CryptoKey and folder handle in IndexedDB after consent; browser/OS security and folder rights still matter.
- Scope/visibility guard before capture, write, readback and completion; pause prevents future runs and is checked again in progress before write. A write already issued cannot be recalled. Local completion/last verified day shown separately from cloud arrival, which remains unverified by the app.
- Independent encrypted recovery passes validated snapshot only to existing restore preview/explicit confirm; no database write at decryption. Same existing root ETag and pre-restore retreat logic.
- Existing test-only Pages remain unpublished. Synthetic mobile v1 test stays available as a local CI build for regression testing, not a live endpoint.
- Remaining acceptance: real Android native folder handle persistence across close/reopen, offline/permission denial, actual OneSync path/filter and remote file retrieval, restoration preview using synthetic staging data, no impact on production. Separate approval for staging deployment and subsequent production rollout. No automatic retention deletion in RC1.
