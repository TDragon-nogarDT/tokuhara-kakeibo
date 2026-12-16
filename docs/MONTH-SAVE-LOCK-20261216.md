# Shared-month browser lock RC2

Same-origin, same UID/month Web Locks exclusive lock, non-queued, spans the complete save or acknowledgement handler. Unsupported browsers fail closed. Existing persistent journal and server CAS remain unchanged. Old app tabs, other devices, cleared storage, browser termination while server request is in flight, and backup restore are not covered by this lock. No full idempotency guarantee. No deployment authorized by this change. VM lock mock is not real browser validation.
