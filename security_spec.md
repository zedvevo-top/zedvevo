# Zedvevo Firestore Security Specification

## 1. Data Invariants
1. **PII & Role Isolation**: Private user emails and subscription flags live in `/users/{userId}` and are readable only by the owner or a verified admin. Clients can never assign themselves `'admin'` role, `verified: true`, or `isSubscribed: true`.
2. **Author Integrity**: Every track (`artistId`), video (`artistId`), feed post (`userId`), payment (`userId`), and withdrawal (`artistId`) MUST match `request.auth.uid` on creation.
3. **Zero Counter Fabrication**: New tracks start with `plays == 0`, `likes == 0`, `downloads == 0`. New videos start with `views == 0`, `likes == 0`, `dislikes == 0`, `commentsCount == 0`. Only authenticated increment/decrement (`±1`) or admin updates are permitted. New nominations start with `votes == 0`.
4. **Atomic Interactions & One-Vote-Per-Category**: Votes use deterministic ID `${categoryId}_${uid}` and require an atomic batch update incrementing `nominations/{nomineeId}.votes` by `1` alongside `existsAfter(/votes/${categoryId}_${uid})`. Follows use `${followerId}_${artistId}` and require atomic `followersCount` adjustment. Video likes/dislikes/saves use deterministic `${videoId}_${uid}` IDs owned by `request.auth.uid`.
5. **Financial State Integrity & Hardened Local Awards**: Payments created by users must start with `status == 'pending'`; withdrawals created by artists must start with `status == 'pending'`. Only verified administrators (or server-side Admin SDK endpoints) can modify `adminSettings`, `award_settings`, `awards_campaigns`, `award_categories`, or `award_nominees`, while payment/vote ledgers (`award_registrations`, `award_votes`, `award_payments`, `award_transactions`, `award_webhook_events`) are admin-readable only and immutable from clients.
6. **Temporal & Privacy Integrity**: `createdAt` and `updatedAt` timestamps must equal `request.time` on creation, and `createdAt` is immutable on update. `userPreferences/{uid}` is strictly private to the signed-in owner or admin.
7. **Immutable Audit & Activity Trail**: `/activityLogs/{logId}` is append-only (`update`/`delete` forbidden), admin-readable only, and blocks non-admins from supplying `adminId` or forging admin action types. Self-switching roles in `/users/{uid}` and `/publicProfiles/{uid}` strictly validates against `['listener', 'artist', 'creator', 'label', 'influencer']`, preventing privilege escalation to `'admin'`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Self-Admin Escalation**: Creating or updating `/users/attacker` or `/publicProfiles/attacker` with `role: 'admin'`.
2. **Subscription Forgery**: Updating `/users/attacker` with `isSubscribed: true`.
3. **PII Scraping**: Reading `/users/victim` or `/userPreferences/victim`, or listing `/users`, `/award_registrations`, or `/activityLogs` as a non-admin signed-in user.
4. **Shadow Field Injection**: Creating `/musicTracks/t1` or `/videos/v1` with extra undocumented fields like `adminApproved: true`.
5. **Fake Play / Vote Inflation**: Creating `/musicTracks/t1` with `plays: 1000000`, updating `videos/v1.views` by `+500`, or updating `/award_nominees/n1` `voteCount` as a non-admin user.
6. **Artist Impersonation**: Creating `/musicTracks/t1` with `artistId: 'other_artist_uid'`.
7. **Duplicate Award Vote**: Updating `award_nominees/nom1.voteCount` or writing `award_votes/v1` directly from the client.
8. **Self-Verifying Payment**: Updating `/payments/pay1` from `pending` to `verified` as the payer.
9. **Self-Paying Withdrawal**: Updating `/withdrawals/wd1` from `pending` to `paid` as the artist.
10. **ID Poisoning**: Creating `/musicTracks/invalid$id/../admin` or a 500-char ID.
11. **Timestamp Spoofing**: Creating `/feedPosts/p1` with backdated `createdAt` not equal to `request.time`.
12. **Comment & Audit Tampering**: Creating `/feedPosts/nonexistent/comments/c1` on a missing post, or updating/deleting `/activityLogs/log1` or spoofing `adminId` in `/activityLogs/log1`.
