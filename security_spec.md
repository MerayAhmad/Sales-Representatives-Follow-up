# Security Specification & Payload-First TDD

## 1. Data Invariants
1. A regular user creating `/users/{userId}` MUST have `userId == request.auth.uid`, `role == 'rep'`, `isActive == true`, and verified email.
2. Only a bootstrapped admin (`eng.meray.ahmad.1989@gmail.com` with `email_verified == true`) or an active supervisor in `/supervisors/{uid}` can list all users, promote/demote a user, or deactivate an account.
3. A `/visit_reports/{reportId}` document MUST have `repId == request.auth.uid` on creation, `reviewStatus == 'pending'`, `supervisorNotes == ''`, `reviewedBy == ''`, `reviewedAtIso == ''`, and server timestamps `createdAt == request.time` and `updatedAt == request.time`.
4. Once `reviewStatus` reaches `'approved'`, non-supervisor field reps cannot alter or delete the report (terminal state locking).
5. A `/visit_reports/{reportId}/photos/{photoId}` document MUST match an existing parent `/visit_reports/{reportId}` owned by `request.auth.uid`, with `dataUrl.size() <= 350000`.
6. All `list` queries on `/visit_reports` by non-supervisors MUST enforce `resource.data.repId == request.auth.uid`.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Self-Privilege Escalation on Signup**: Rep creates `/users/{uid}` with `role: "supervisor"`.
2. **Role Tampering on Profile Update**: Rep updates `/users/{uid}` changing `role` from `"rep"` to `"supervisor"`.
3. **Ghost Field Injection**: Rep creates `/visit_reports/{id}` with an extra undocumented key `isVerified: true`.
4. **Identity Spoofing on Report**: Rep A creates `/visit_reports/{id}` with `repId: "repB_uid"`.
5. **Pre-Approved Report Spoofing**: Rep creates `/visit_reports/{id}` with `reviewStatus: "approved"`.
6. **Review Action by Non-Supervisor**: Rep updates their own report's `reviewStatus` to `"approved"` or edits `supervisorNotes`.
7. **Post-Approval Tampering**: Rep attempts to edit `orderValueSyp` or `notes` on a report where `existing().reviewStatus == 'approved'`.
8. **ID Poisoning**: Client attempts to create `/visit_reports/bad$id..with/../slash` or 200-char ID.
9. **Denial-of-Wallet Oversized String**: Client submits `notes` of 10,000 characters or `photo.dataUrl` > 350KB.
10. **PII Blanket Read**: Rep A attempts `get(/users/repB_uid)` or `list(/users)`.
11. **Cross-Rep Report Scraping**: Rep A attempts `list(/visit_reports)` without `where('repId', '==', repA_uid)` or attempts `get(/visit_reports/repB_report)`.
12. **Unverified Email Spoofing**: Request with `email == 'eng.meray.ahmad.1989@gmail.com'` and `email_verified == false`.
