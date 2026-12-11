# Native backend migration
Study Planner keeps its original frontend domains. API origin: https://score2.yhwlwl.xyz.
Authentication storage key remains sb-kdwpmcdxapwecbfrvqtm-auth-token so existing browser sessions survive the URL change.
Never place the service credential in a VITE variable. All credentials, dumps, user data and attachments stay outside git.
## Authority and boundaries
The gate independently selects study and STA authorities. STA website remains on its source until its actual production deployment is accessible; do not fence its eight tables early.
Study cutover fences 27 auth tables and six public tables, takes a final snapshot, verifies sorted per-row SHA256 equality, materializes original files through Storage API and restores original object ownership. Keep source write fences after promotion.
QA uses sta_legacy_stage and storage-files. Production uses sta_legacy and live-storage-files. QA SMTP captures all mail. Production uses the existing verified sender; never run synthetic mail or finance actions against production.
The source-wide permissive storage policy is excluded; retain scoped feedback policies.
## Operational order
Prepare schema and configs; deploy frontend against source-mode gate; gate study maintenance; install source fence; finalize-study.py; launch-production.py; preload-storage.mjs; restore-storage-owners.py; readonly checks; change runtime mode to native and gate study to native.
Inspect failed steps before retrying. A populated native production database must never be overwritten. Never return to stale source writes after native accepts writes.
Keep original snapshots, logs, source versions, object manifests and final fingerprints.
## Validation
36 isolated HTTP checks pass, including old refresh-token compatibility, signup confirmation, password login, refresh, RLS, guest feedback, private file ownership/signing and admin permissions. Production code typecheck and bundle pass on Vercel Node 24.
Full test suite: 93 pass / 4 fail in both patched candidate and unmodified main control. Existing failures are in tests/long-task-settings.test.ts and tests/current-conflicts-scope.test.ts; no planner algorithm or tests were changed.
