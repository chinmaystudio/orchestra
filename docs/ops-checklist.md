# Operator release checklist

Record the environment, UTC time, reviewer and deployment IDs beside every result. A local pass does not satisfy a live gate.

- [ ] Dedicated Supabase staging project ref and plan confirmed; Data API and new public grants off, direct/session migration login separate, three serverless transaction logins scoped. Run the no-network preflight, then probe the real staging boundary using synthetic records only. No automatic free backups assumed.
- [ ] Reviewed and frozen lockfile; no advisory above the project's permitted threshold.
- [ ] Empty-database migration and upgrade checks; scoped reader/writer/claimer roles and explicit bootstrap.
- [ ] Independently stored encrypted backup; timed restoration to a different disposable database verified against counts and primary keys.
- [ ] Production worker-only ingress and direct Vercel denial from both deployment and preview aliases; no browser or response leaks of secrets.
- [ ] Verified Supabase email/password round-trip, email confirmation, no public signup, provider/local session revocation, tested mail recovery, CSRF, invite handling and passkey escalation on real staging origins. Test identity injection disabled.
- [ ] Two synthetic workplaces remain isolated through task listings, file downloads, search, agent tools and background jobs.
- [ ] Duplicate requests do not duplicate persisted work; concurrent reassignments have one final assignee; stale writes return conflicts.
- [ ] One real model completion, atomic budget settlement, timeouts and no-overage controls verified. Local and hosted data boundary tested separately.
- [ ] A confirmed scheduled tick wakes only eligible jobs. Exercise process loss after provider operation, lease expiry, cancellation and recovery.
- [ ] One human review per exact deliverable version; revision changes only affected steps. No permission to send externally.
- [ ] Phone and desktop: create/read/edit/return; keyboard navigation, safe area, scrolling, retry, dark mode. Compare real captures with supplied reference.
- [ ] Production built assets lack development fixtures, test-only routes and private API documentation. Verified security headers and correct API error content type.
- [ ] Alert routing, job-age threshold, retention and zero-secret logs exercised. Rehearse schema-compatible rollback after a staged breakage.
- [ ] Authorization to publish audience / live URLs; archive signed proof, not passwords or raw employee records.

If a dependency is absent or credentials cannot be verified, mark **unverified** with the exact prerequisite. Do not downgrade protections or label a mock as a real pass.
