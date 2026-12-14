# Zedvevo Firestore Security Specification

## 1. Data Invariants
1. **PII & Role Isolation**: Private user emails and subscription flags live in `/users/{userId}` and are readable only by the owner or a verified admin. Clients can never assign themselves `'admin'` role, `verified: true`, or `isSubscribed: true`.
2. **Author Integrity**: Every track (`artistId`), video (`artistId`), feed post (`userId`), payment (`userId`), and withdrawal (`artistId`) MUST match `request.auth.uid` on creation.
3. **Zero Counter Fabrication**: New tracks start with `plays == 0`, `likes == 0`, `downloads == 0`. New videos start with `views == 0`, `likes == 0`, `commentsCount == 0`. New nominations start with `votes == 0`.
4. **Atomic Interactions & One-Vote-Per-Category**: Votes use deterministic ID `${categoryId}_${uid}` and require an atomic batch update incrementing `nominations/{nomineeId}.votes` by `1` alongside `existsAfter(/votes/${categoryId}_${uid})`. Follows use `${followerId}_${artistId}` and require atomic `followersCount` adjustment.
5. **Financial State Integrity**: Payments created by users must start with `status == 'pending'`; withdrawals created by artists must start with `status == 'pending'`. Only verified administrators can transition payment or withdrawal statuses or modify `adminSettings`.
6. **Temporal Integrity**: `createdAt` and `updatedAt` timestamps must equal `request.time` on creation, and `createdAt` is immutable on update.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Self-Admin Escalation**: Creating `/users/attacker` with `role: 'admin'`.
2. **Subscription Forgery**: Updating `/users/attacker` with `isSubscribed: true`.
3. **PII Scraping**: Reading `/users/victim` or listing `/users` as a non-admin signed-in user.
4. **Shadow Field Injection**: Creating `/musicTracks/t1` with extra undocumented field `adminApproved: true`.
5. **Fake Play Inflation**: Creating `/musicTracks/t1` with `plays: 1000000` or updating `plays` by `+500`.
6. **Artist Impersonation**: Creating `/musicTracks/t1` with `artistId: 'other_artist_uid'`.
7. **Duplicate Award Vote**: Creating `/votes/cat1_attacker` a second time or incrementing `nominations/nom1.votes` without a corresponding `/votes/cat1_uid` write.
8. **Self-Verifying Payment**: Updating `/payments/pay1` from `pending` to `verified` as the payer.
9. **Self-Paying Withdrawal**: Updating `/withdrawals/wd1` from `pending` to `paid` as the artist.
10. **ID Poisoning**: Creating `/musicTracks/invalid$id/../admin` or a 500-char ID.
11. **Timestamp Spoofing**: Creating `/feedPosts/p1` with backdated `createdAt` not equal to `request.time`.
12. **Comment Orphan / Hijack**: Creating `/feedPosts/nonexistent/comments/c1` on a missing post or with `userId != request.auth.uid`.
