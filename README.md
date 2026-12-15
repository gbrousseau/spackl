# Spackl

Spackl is a cross-platform mobile application built with Expo and React Native. It enables users to manage contacts, share calendars, and collaborate efficiently. The app supports both iOS, Android, and Web platforms, leveraging Expo's powerful ecosystem and Firebase for backend services.

## Features

- Contact management with search and group support
- Calendar sharing and event management
- Real-time updates using Firebase
- Expo Router for navigation
- Platform-specific optimizations (iOS, Android, Web)
- Modern UI with theming and dark mode
- Push notifications and SMS invites
- Integration with device features (contacts, calendar, haptics, etc.)

## Installation

1. **Clone the repository:**
   ```bash
   git clone <your-repo-url>
   cd spackl
   ```

2. **Install dependencies:**
   ```bash
   npm install
   # or
   yarn install
   ```

3. **Set up environment variables:**
   - Copy `.env.example` to `.env` and fill in your Firebase and other API keys as needed.
   - Download Firebase's Android and iOS configuration files for your registered
     apps. Keep `google-services.json`, `android/app/google-services.json`, and
     `GoogleService-Info.plist` local and untracked. For native Android builds,
     place the Android file in `android/app/` as well as the project root.

Firebase client configuration and `EXPO_PUBLIC_*` values are included in the
app and are not secrets, even if stored outside Git. Protect Firebase data with
Authentication, Firestore rules, and App Check where appropriate; restrict API
keys by API and application where supported. The current Maps web-service calls
use a client-visible key: restricting or rotating it alone cannot hide it. Move
those calls behind an authenticated, rate-limited backend before relying on a
server-only Maps key. Never put service-account keys or signing credentials in
the app or repository.
Removing a key from the current tree does not remove it from Git history, clones,
or previously distributed builds. Review and restrict or rotate exposed keys in
Google Cloud/Firebase, then update local and EAS configuration and rebuild.
Coordinate any history cleanup separately with repository collaborators.

## Usage

After signing in, Home links to event creation, the calendar, invitations,
contacts and availability, and calendar-sharing settings. The Calendar tab
continues to provide its own event-creation button.

### Test on iOS and Android

This app uses native modules, including Google Sign-In, so install a **development build** on each device. Expo Go cannot run the complete app. Set the Firebase and platform-specific Google client IDs in `.env` using `.env.example` as a guide. The Android application ID is `com.hammer.spacklapp`, matching the Android app registered in `google-services.json`; iOS uses `com.spackl.app`.

For physical devices on the same Wi-Fi network as your computer:

```bash
npm start
```

Open the installed development build and scan the QR code. If LAN discovery fails, run `npm run dev:tunnel` to use tunnel mode instead. Rebuild the development client after changing native packages or app configuration.

- **Android:** With Android SDK and a connected device (`adb devices`) or running emulator, run `npx expo prebuild --platform android --no-install` once to apply native config changes, then `npm run android` to build and install locally. Alternatively run `npm run eas:build:android:dev` to build an installable APK with EAS, then install it on your device.
- **iOS:** On macOS with Xcode, run `npm run ios` for a simulator or configured device. From Linux, use `npm run eas:build:ios:dev` for an EAS development build; installing on a physical iPhone requires Apple signing credentials and device registration. There is no local iOS simulator on Linux.

The `build:android` and `build:ios` scripts export JavaScript bundles only; they do not create installable apps. On macOS, use `npx expo prebuild --platform ios --no-install` before the first local iOS build or after native config changes. `npm run prebuild` regenerates native projects with `--clean`, so only use it when you explicitly intend to replace generated native files.

For USB-only Android testing with an already installed development build, stop
any existing Metro server, then run:

```bash
adb reverse tcp:8081 tcp:8081
node --dns-result-order=ipv4first node_modules/expo/bin/cli start --dev-client --localhost --port 8081
```

Open `http://127.0.0.1:8081` in the development client's server URL field. Keep
Metro running and the phone connected. Repeat `adb reverse` after reconnecting.
IPv4-first resolution avoids binding Metro only to `::1` on hosts where the USB
forwarder needs IPv4 localhost.

### Web Support

```bash
npm run web
# or
yarn web
```

## Development

- **Expo Router** is used for navigation. See the `/app` directory for route structure.
- **Firebase** is used for authentication, data storage, and notifications. Configure your Firebase project in `firebaseConfig.ts`.
- **Ngrok** can be used for tunneling if you need to test webhooks or external integrations.
- **TypeScript** is used throughout the project for type safety.

### Stabilization checks (Android first)

```bash
npm run typecheck
npm test -- --runInBand
npm run lint
```

ESLint uses the flat configuration required by ESLint 9. Existing lint errors
(including explicit `any` types and unescaped JSX text) remain visible; they are
not disabled or suppressed to produce a passing result. Jest uses React Native's
mocked fetch to avoid loading Expo's native fetch module during test teardown.

Firebase Auth persistence is the only session authority. The app waits for its
initial callback before redirecting, and authenticated contact/invitation links
and public legal pages remain accessible. The legacy JSON session cache is
discarded. Authentication no longer requests phone-state or contacts permissions
or invents a phone number from device metadata. Phone verification is not yet
implemented.

The contacts provider waits for sign-in before requesting access. Denied access
or load failures show an error instead of sample people; enable access in device
settings and retry. Browser contact access is explicitly unsupported.

Before calling this phase device-validated, use a development build and disposable
test data to check on Android:

- Cold-start signed out, then sign in and restart the app; the session should
  restore without a login-screen redirect.
- Open contact/invitation detail screens and legal pages; they should not bounce
  back to the calendar. Legal pages must also work during registration.
- Deny contacts access; sign-in must still work. Enable access in Android Settings,
  then retry contact loading; only actual device contacts should appear.
- Cancel Google sign-in; remain on the sign-in screen with an error.
- Sign out, restart, and confirm the previous account is not restored.
- Reopen the app and change notification preferences; initialization should not
  repeat continuously.

This phase does not change the Firebase schema, repair calendar synchronization,
or make calendar sharing safe for an external beta.

### Step 2: canonical Firebase storage

The current app uses schema version 2:

| Path | Purpose |
| --- | --- |
| `users/{uid}` | Private account profile; group membership is not duplicated here |
| `users/{uid}/events/{eventId}` | One private event per stable, generated cloud ID |
| `invitations/{eventId}_{encodedRecipientKey}` | One invitation per event and delivery identity |
| `users/{uid}/groups/{groupId}` | Private groups with persisted member contact snapshots |
| `users/{uid}/devices/{installationId}/eventMappings/{eventId}` | This installation's native event/calendar IDs |
| `users/{uid}/sharing/settings` | Owner-private selected native calendar IDs |
| `users/{uid}/privateAvailability/schedule` | Owner-private busy-block schedules and labels |
| `sharingGrants/{ownerUid}_{recipientUid}` | Explicit owner-to-recipient availability permission |
| `availability/{ownerUid}` | Published time window and server publication timestamp |
| `availability/{ownerUid}/blocks/{blockId}` | Busy start/end timestamps and publication timestamp only |

Events store an owner UID, revision, timestamps, organizer, details and attendees.
Dates are Firestore Timestamps in storage and JavaScript Dates in service results.
Native event IDs never double as cloud event IDs. Organizer event/invitation
writes and newly created organizer mappings commit together in a transaction.
Concurrent stale event edits fail explicitly rather than overwriting a newer revision.

Invitations contain the details of the specific invited event, not access to the
organizer's other events. Invitation detail routes preserve literal percent escapes
in document IDs by reading raw navigation params, avoiding a second URL decode
before the Firestore lookup. Delivery uses a matched UID when available, otherwise
an email address, otherwise an explicit international phone number (`+country
code`); local-only numbers are not assigned an assumed country. Reading an
email/phone invitation requires the corresponding verified Firebase Auth claim.
Step 3 adds email verification and opt-in exact-email discovery (see below).
An unverified email/password account can create events and groups,
but cannot receive invitations addressed only to its email.

Opening a linked event from Spackl's calendar shows its creator as a read-only
Organizer under Participants. Recipient devices resolve this from their own
invitation and local mapping, not by reading the organizer's private event.
The organizer is not added to the invitee list or sent a new invitation.

The Invitations tab shows a live count of active invitations awaiting a response,
including on app startup. Opening an invitation does not clear it; responding or
organizer cancellation does. The count excludes responded invitations, deduplicates
verified delivery identities, and is cleared on account changes. A failed count
shows an explicit notice and retry rather than implying there are no invitations.
This is an in-app indicator, not an operating-system push notification or unread tracking.

There are at most 100 invitees per event, allowing one atomic write. Repeated
addresses produce one invitation. Organizer edits preserve RSVP fields; removing
an attendee or deleting an event marks the invitation cancelled. Deleted events
remain as cancellation tombstones for future synchronization. A normal repeated
invitation acceptance updates its device mapping instead of creating another
native event. Calendar failures after a cloud change are reported as partial
success and can be retried. Step 5 adds durable foreground reconciliation of
events already linked to this phone; creating an invitation's first phone event
still requires an explicit response and retry if that initial creation fails.
Unsaved organizer edits are not queued offline.

Group members reload from their stored snapshots. Contact IDs remain local
address-book IDs; discovered account UIDs are separate. Group changes no longer
silently rewrite old event recipients; see Step 6 for group invitation selection.
The unused, conflicting calendar-sync writer was removed; its replacement is
the foreground synchronization described in Step 5 below.

As agreed for development, legacy test records are left in place, not migrated
or deleted. Old top-level event arrays and invitation arrays are not read by
the new app. Unversioned groups are ignored. The old sharing paths remain denied.
Step 4's first busy/free publication and all grants require explicit actions.
Subsequent publications can be enabled per phone in Step 5.
Existing rules must be replaced for these authorization changes to take effect:

```bash
npm run firebase:deploy:rules
```

Deploy these rules together with this app version; old builds use incompatible
storage paths. No composite indexes are required by the current owner-scoped
and single-delivery-field queries.

Additional validation:

```bash
npm run typecheck
npm test -- --runInBand
npm run test:rules # Requires JDK 21 or newer.
```

The rules tests use only the `demo-spackl` Firestore emulator on localhost port
8185, not the configured live Firebase project. The current emulator requires
Java 21 or newer; keep the Android build's Java 17 configuration unchanged. For
example, on Linux with the system Java 21 installation:

```bash
JAVA_HOME=/usr/lib/jvm/java-21-openjdk PATH=/usr/lib/jvm/java-21-openjdk/bin:$PATH npm run test:rules
```

After deploying the rules, test with new disposable records on Android:

- Create an event without invitees; reopen it from the phone calendar, edit it,
  restart the app, and delete it. Confirm the phone calendar reflects each action.
- Edit that same event twice, including after creating a different event. Its
  title, dates, notes, and typed location must persist without creating duplicates.
- Try saving an event whose end is at or before its start. The form must retain
  your input and show "Check event details", not a development error overlay.
- Open Contacts > Manage Groups to create a group. Open it to rename it or add
  and remove members. Restart the app and confirm its name and members persist.
  Delete a disposable group using the confirmation dialog; this must not remove
  device contacts or existing event invitations. A contact profile's Add to Group
  action remains available as another way to assign membership.
- Switch accounts and confirm group state from the previous account is cleared.
- Contacts and Settings must open Manage Calendar Sharing and explain that event
  details stay private and automatic publication is off by default.

### Step 3: verified email and opt-in contact discovery

- Settings > Email Verification & Contact Discovery sends a Firebase verification
  email. Open its link, return to the app, and select Check Verification. Returning
  to this screen also refreshes the Firebase user and forces fresh authorization
  claims, so email invitations become available without signing out.
- Discovery is off by default. Enabling it publishes only the verified email and
  account UID at `emailDirectory/{emailKey}`. Keys lowercase the email and escape
  percent signs and slashes. Only the verified owner can publish or remove their
  entry. Other verified users can perform exact document lookups; collection lists,
  including filtered queries, are denied. This is not calendar-sharing permission.
- Contacts > Find Spackl contacts asks permission before looking up the device
  contacts' emails in Firebase. Names, phone numbers, and calendar data are not
  uploaded. All available email fields are checked; matched contacts show On Spackl.
  Completed lookups open the Spackl filter and clear the previous search so matches
  are immediately visible. Use All contacts to return to the device list. Search
  checks all email fields; tap a contact to open their profile, groups and shared
  availability (viewing still requires a sharing grant). Contacts and sharing
  controls scroll together rather than shrinking the list beneath fixed panels.
  For zero matches, the screen shows how many contacts have emails and explains
  that the other account must enable discovery and its verified email must be
  saved on this device. My Discovery Settings opens this user's own opt-in controls.
  Ambiguous multi-account contacts are marked rather than choosing an arbitrary UID.
  Newly selected matched invitees use the account UID; existing UID invitees retain
  that identity when edited.
- Find Spackl contacts uses fresh server reads and saves the confirmed results in
  account-scoped local storage on that phone. Reloading the app or refreshing device
  contacts restores those matches without another Firebase lookup. Only normalized
  checked emails and matching account IDs are cached, not contact names, phone
  numbers, images or calendar data. Device contact details are still loaded locally.
  Changed or newly added emails must be checked again before that contact can bind
  to an account; ambiguous multi-account results remain unbound. Switching accounts
  never exposes another account's matches. Storage errors are visible and native
  contacts remain available if a saved cache cannot be restored.
- Saved matches are previous discovery results, not live account status or calendar
  authorization. Use Find Spackl contacts again after discovery/account changes or
  when adding/changing contact emails. No automatic contact-email uploads are added.
  Turning discovery off does not cancel existing invitations, and availability
  continues to require current server-authorized sharing grants.
- SMS verification and phone matching are deferred. Exact email lookup is not
  rate-limited by these rules: verified users can guess addresses, so this is suitable
  only for a controlled beta until server-side abuse protection/App Check is added.
  Account deletion or email changes outside the app need directory cleanup by an
  administrator; those account-management flows are not implemented yet.

Deploy the updated rules before testing discovery (`npm run firebase:deploy:rules`).
On two disposable accounts:

1. Send and complete email verification on each phone. Check Verification must
   show Email verified; failed sends must not claim success.
2. Enable discovery on one account, add its email to the other phone's contacts,
   refresh contacts, and run Find Spackl contacts. Confirm On Spackl appears.
3. Disable discovery, repeat matching, and confirm the badge disappears.
4. Send an invitation to the verified recipient, accept it, and confirm it appears
   once in the recipient's native calendar. Reopen/edit it on the organizer's phone
   and confirm the recipient's UID is not replaced. Test automatic propagation
   of organizer changes using the Step 5 checklist.

### Step 4: selected-calendar busy/free sharing

Open **Contacts or Settings > Manage Calendar Sharing** on a verified account.
Choose device calendars, then **Publish / Refresh Availability**. Publishing
replaces the previous snapshot atomically, covering local midnight today through
90 days later. Changing selections has no effect until another publication.
Overlapping and adjacent events merge into busy intervals, clipped to that window.
Events reported as free or canceled are excluded; all-day events block local days.
Recurrences use the instances returned by the native calendar API.

Only interval start/end and a server publication timestamp enter the shared block
documents. No titles, locations, notes, attendees, event IDs, or native calendar IDs
are exposed. Selected native calendar IDs stay under the owner's private settings.
There is no grant by default: explicitly share with a matched Spackl contact, and
use **Revoke** to remove access. Old grants remain revocable even when the contact
is no longer in the address book or is no longer discoverable.

Recipients open incoming availability links in Contacts/Settings, or **View Shared
Availability** on a matched profile. The view shows one day at a time in the viewer's
time zone. Outside the published window, missing data, and publications over 24
hours old are **unknown**, never free. Reads require a server connection; a live
grant listener clears displayed data after revocation or loss of server-verified
authorization. Already seen/copied data cannot be retracted from another person.
No busy blocks are imported as detailed events into a recipient's native calendar.

Manual publication and refresh remain available. Step 5 adds optional automatic
publication and foreground refresh without expanding anyone's sharing permissions.
Each publication is limited to 450 writes including obsolete-block deletion and
settings; exceeding that bound fails visibly without replacing the old snapshot.
Publications are per account, so publishing from another phone replaces that
account's snapshot with that phone's selected calendars.

#### Private busy blocks (feature-gated)

With `EXPO_PUBLIC_PRIVATE_BUSY_BLOCKS_ENABLED=true`, open **Home > Private Busy
Blocks** or **Manage Calendar Sharing > Manage Private Busy Blocks**. Add, edit,
or delete a one-time block or a weekly repeating block; labels and schedules
remain private. No event is created or changed in the phone calendar. Repeating
blocks keep the time zone in which they were created, including when you travel.
An end time at or before the start time ends the following day; equal times block
24 hours. An optional repeat end date is inclusive. Daylight-saving gaps and
overlaps use the earlier/forward-compatible interpretation; an invalid interval
on a transition is rejected for adjustment.

Saving or deleting a block republishes the combined busy intervals immediately
and atomically, subject to the 90-day window and publication limit above. If the
result cannot be confirmed, reload blocks before retrying. You can use blocks
without phone calendars or calendar permission; an explicit blocks-only empty
publication warns that the whole window will appear free. If another phone has
published a different calendar selection, first publish the intended selection
on this phone before modifying blocks. After a successful publication, automatic
updates can be enabled on this phone even when no calendars are selected.

The flag defaults to false. Deploy and verify the corresponding Firestore rules
before enabling the feature in any build. Once an account creates a private
schedule, older or flag-disabled builds cannot publish that account's availability;
coordinate upgrades across devices and do not roll back to those builds without
a migration plan. This feature still requires Android and iOS device validation.

After deploying the rules, test with two verified disposable accounts:

1. Create overlapping, all-day, and free events with distinctive private titles.
   Select only their calendar and publish; events on unselected calendars must
   not affect the shared schedule.
2. Confirm the second account cannot view availability before receiving a grant.
   Grant it access and confirm only Busy/Free times appear, with no private text.
3. Edit/delete an event, publish again, then refresh the recipient view. Confirm
   changed intervals and no duplicates. Restart and check selections/grants persist.
4. Leave the recipient's view open and revoke its grant. Its intervals must clear;
   reopening or offline access must not restore them.
5. Check days outside the window and stale snapshots: neither may claim free time.

### Step 5: foreground synchronization and durable retry

In **Manage Calendar Sharing**, publish a selection on this phone, then enable
**Automatic availability updates**. The switch is off by default and is saved
locally per account and installation. Existing cloud selections alone do not
enable it: publish again on this phone before first enabling the switch.
Only this phone's last successfully confirmed publication selection is used;
changing checkboxes without publishing cannot silently expand the shared data.
Disabling the switch stops future automatic publications, but does not delete
the last publication or revoke existing grants. Another phone can still replace
the same account's shared snapshot.

Sync runs on sign-in/session restoration, return to the foreground, after
successful in-app event/RSVP changes, and every five minutes while open. It never
requests new calendar permission in the background or automatically accepts an
invitation. Already linked organizer events and accepted/interested invitations
are refreshed from server data; cancellations and declined invitations remove
their linked native events. Unchanged applied revisions are skipped, preserving
native-only edits until the organizer changes the cloud event. The first sync of
older mappings restores their current cloud details. New/unmapped invitations
must still be added through an explicit response; no new native events are
created by automatic sync. Missing or unverifiable source records cause a visible
error, not speculative deletion.

Sharing settings show the number of calendars saved for automatic updates on this
phone. The switch cannot be enabled until this phone has a published selection.
An existing cloud publication or checked calendar is not proof of that local
setup: if the saved count is zero, confirm **Publish / Refresh Availability** on
this phone, then enable the switch. Calendar selections from another phone are
never adopted silently.

Calendar mutations and publications are serialized. Pending reconciliation is
marked in account-scoped local storage before a pass and cleared only after
success; every restart rebuilds work from fresh server records instead of
replaying private or obsolete payloads. Failed passes retry after 5, 10, 20, 40,
then 60 seconds while foregrounded. An outstanding network write is not
duplicated; after 30 seconds a waiting message explains that work remains pending.
The global **Retry Calendar Sync** and sharing screen's **Sync Now** remain
available. Sync errors never turn an unreadable calendar into a free schedule.
There is no operating-system background job or push-triggered sync yet.

Open shared availability watches server publication changes and grant revocation,
and reloads when the app returns to the foreground. Cached authorization cannot
restore access. Missing/revoked permission is a normal blocked-access state:
busy/free blocks are cleared and an access notice is shown, rather than a raw
Firebase permission error. Late reads, errors and cached grant snapshots cannot
replace a confirmed revocation or restore its intervals. Network and invalid-data
failures still produce explicit errors, never an apparently free schedule.
Contacts/Settings and the calendar/invitation screens refresh
after foreground sync. Busy blocks remain in the app, not in native calendars.
Calendar reads and publications check existing calendar permission first. Already
granted access is reused without reopening Android's permission activity, avoiding
a foreground-sync/calendar-refresh loop. Missing access still prompts during
explicit calendar loading/publication and reports denial; automatic sync retains
its permission check and does not request access.
No Firestore rule/schema changes are required beyond the deployed Step 4 rules.

Use two verified disposable accounts on phones to check:

1. Publish a selected calendar, leave the switch off, edit its native event, and
   reopen Spackl. Confirm the shared publication is unchanged. Enable automatic
   updates, reopen, and confirm only the previously published selection updates.
2. Leave the recipient's availability screen open. Change and republish on the
   owner phone; the recipient must update without pressing Refresh. Revoke access
   while the recipient is backgrounded and reopen: no intervals may reappear.
3. Accept an invitation once. Edit its title/time/location on the organizer's
   phone, then reopen the recipient app. Confirm that the same native event updates.
   Cancel it and reopen; it must disappear without duplicate events or an RSVP reset.
4. Disconnect networking during sync. Confirm an error/waiting message, then restore
   connectivity; pending work should finish. Repeat with an app restart. Revoke native
   calendar permission and confirm an error rather than an empty/free publication.
5. Switch accounts and restart. Automatic selections/status must not carry across
   accounts. A second phone must opt in independently; unsaved checkbox changes and
   unmatched/ungranted contacts must not become shared automatically.

### Step 6: group invitation selection and review

In the event editor, choose **Participants > Add**, then **Contacts** or **Groups**.
Email-only contacts are supported. Selecting a group copies its current member
names and delivery addresses into the event draft; it does not send anything yet.
The same group can be added again to explicitly add its current members, but this
never automatically removes previously selected recipients.
Group additions merge with the latest draft even when presses are queued before
a re-render; re-adding unchanged members leaves other groups' recipients intact.

Overlapping selections are deduplicated using the same delivery key as storage:
matched UID first, otherwise normalized email, otherwise international phone.
Names alone or different unlinked addresses do not establish that two recipients
are the same person. A saved group contact ID is used to recover a local matched
UID only when its saved email also matches, avoiding recycled/cross-phone ID
confusion. Invalid members, empty groups, and selections exceeding 100 unique
recipients produce an explicit error without partially adding the group.

Remove unwanted recipients from Participants. **Review Invitations** shows the
final delivery list and any existing invitations that will be cancelled.
**Back to Editing** lets you revise it; only **Confirm & Save** commits the event
and invitations. Save failures remain visible in the review for explicit retry.
Events without current or removed invitees retain their direct-save workflow.

Events store recipient snapshots, not live group references. Renaming, editing or
deleting a group never expands or cancels an already selected or saved event's
invitations. Reopening an event restores its own saved invitees without re-matching
or re-expanding groups. Organizer edits keep deterministic invitation IDs and
recipient RSVP fields; removing invitees cancels their invitations as before.
No new schema, Firestore rules, indexes, native dependencies, or push delivery
were added. The old notification placeholder that only logged private recipient
and event details was removed; actual push delivery remains Step 7.

Device checks:

1. Add an individual and two groups containing that same contact. Review should
   show that delivery identity once; nothing is sent before confirmation.
2. Confirm and check the recipient gets one invitation and one accepted phone
   event. Edit the organizer event and confirm the RSVP and phone event survive.
3. Change or delete a source group, then reopen the event: its saved recipients
   must remain unchanged, with no unsolicited invitations or cancellations.
4. Explicitly remove a recipient from the event, review the cancellation, and
   confirm: their invitation should be cancelled and their linked event removed
   on the next foreground sync.

### Step 7: Android invitation push foundation

The Android implementation uses **direct FCM and Firebase Cloud Functions**, not
Expo's push relay. It is intentionally disabled unless
`EXPO_PUBLIC_ANDROID_PUSH_ENABLED=true` is included in the app build. No Functions,
rules or credentials are deployed by installing dependencies or running tests.
The existing invitation badge and foreground sync work independently of push.

Private test deployment (December 2, 2026): Firestore rules and both Node 22
Functions (`setPushDevice`, `invitationPush`) are deployed to `spacklapp` in
`us-central1`. Both Functions report ACTIVE; the live registration endpoint rejects
signed-out requests. The FCM API is enabled and Android configuration matches the
project/package. The local development rollout flag is enabled; the example
environment remains disabled by default. These checks do not prove phone delivery.
FCM device tests, TTL cleanup setup and App Check/native attestation remain pending
before an external beta.

- Push requires explicit opt-in for each account on each installation, plus Android
  notification permission. Old global/cloud preferences never enable another phone.
  Settings shows registration failures and a retry action rather than silently
  reporting success. Event reminders are explicitly unavailable in this beta;
  the old disconnected reminder preference is no longer presented as working.
- The authenticated `setPushDevice` callable stores Android tokens in server-only
  `pushDevices` documents, keyed by token hash. Rebinding the same token replaces
  its account destination. Registration refreshes on foreground and token rotation;
  inactive registrations expire after 30 days. Open the app to renew them.
- Sign-out revokes the phone's registration **before** Firebase sign-out. If push
  was registered and server cleanup fails/offline, sign-out stays blocked with an
  explicit error until cleanup can succeed. The account's local opt-in is retained
  for its next sign-in; another account starts opted out.
- `invitationPush` sends generic new/change/cancellation alerts. No event names,
  dates, locations, notes, organizer names or emails appear in notification content.
  Payloads contain the invitation ID, destination UID and a stable notification tag
  as routing/deduplication hints.
  The ID may itself contain a recipient address; data is not displayed on the lock
  screen, but must still be treated as private. Never log tokens or payloads.
- Taps wait for auth restoration, reject another account's payload, and fetch the
  invitation from the server under current Firestore rules before navigating.
  They preserve literal percent escapes in canonical IDs. Offline or denied reads
  cannot open cached private details through the notification handler. Push never
  accepts an invitation or writes to a native calendar.
- Server delivery checks current versions/registration ownership, verified Auth
  identities, opt-out and expiry. RSVP-only writes and declined invitations do not
  generate alerts. Receipts and retry leases suppress completed trigger duplicates;
  transient FCM failures retry and permanently invalid tokens are removed.
  FCM send and receipt writes cannot be atomic: a crash between them can resend.
  Stable Android notification tags replace repeated alerts for the same invitation.
- Beta delivery caps are 100 sends per organizer/minute and 30 per recipient/minute,
  counted per destination device and attempt, including retries. Registration calls
  are limited to 60/account/minute.
  Throttled alerts are recorded and logged without private data; invitations remain
  available in-app. Push is best effort, not the source of truth. A one-hour FCM
  lifetime limits stale offline alerts.

Local validation:

```bash
npm ci --prefix functions
npm --prefix functions run check
npm run test:push-server
npm run test:rules
npm run typecheck
```

Functions target Node 22. Use that runtime for deployment-equivalent validation.
The sender's local tests use fake Auth/Firestore/FCM adapters; they do not prove
delivery through Google's live infrastructure.

**Separate approval/setup is required before live testing:**

1. Confirm the Firebase project, Blaze billing, budget alerts and FCM API access.
   Verify the Android package's Firebase native configuration without committing
   service-account keys. Cloud Functions uses managed credentials, not an uploaded
   private key in app code.
2. Deploy the reviewed Firestore rules and the `push` Functions codebase to that
   project. Configure Firestore TTL on `expiresAt` for `pushDevices`,
   `pushDeliveries` and `pushLimits` to clean up expired server records.
   The sender ignores expired devices even before TTL deletion.
3. Keep the rollout flag false until the backend is available; then enable it in
   a configured Android development/preview build. Do not assume Expo Go, a config
   file, or an installed notification module proves native FCM is operational.
4. On B, opt in in Settings. From A, invite B, edit the event, and cancel it.
   Test foreground, background and a normally closed app; verify generic lock-screen
   content, one current tray entry, correct tap destination and preserved RSVP.
   Android **Force stop** can prevent FCM until the app is manually reopened.
5. Test denied/revoked OS permission, token refresh, opt-out, failed offline
   sign-out, successful sign-out, account switching, duplicate triggers and offline
   recovery. No new alerts should be delivered after server revocation, though an
   already queued FCM message or tray entry can remain; its tap must reject a
   different signed-in account. Test cold launch in a preview APK without Metro.

This is not a declaration of beta readiness. Live delivery and cold-start routing
remain unverified until the above device tests pass. Callable App Check enforcement
and native attestation are **not configured yet** and are required before an external
beta; rate caps alone are not complete abuse protection. Account deletion/data
cleanup, release/privacy review and the existing Google OAuth issue remain separate
launch gates. iOS APNs/FCM transport and native validation are not implemented here.

### Android APK builds and Firebase App Distribution

Use the **preview** EAS profile for a standalone Android APK, not the development
client or `npm run build:android` (which only exports JavaScript/assets). Preview
uses the remote `preview` environment, managed Android signing credentials and
automatically incremented Android version codes. EAS builds the APK; **Firebase
App Distribution** delivers that downloaded APK to selected testers. A Firebase
App Distribution Gradle plugin or Google Play submission is not required.

The Android package is `com.hammer.spacklapp`, registered in Firebase project
`spacklapp`. The App Distribution API and this app's release-list access have been
checked. This verifies access, not a successful APK build or tester release.

**Build setup**

1. Review the local `.env`: it must contain only public client configuration,
   never service-account credentials or signing passwords. Push it to this Expo
   project's preview environment when configuration changes:

   ```bash
   npx eas-cli env:push preview --path .env
   ```

   `.env` is ignored and is not automatically sent to the cloud build. Keep the
   six required `EXPO_PUBLIC_FIREBASE_*` configuration values consistent with
   `spacklapp`; include the public OAuth client configuration used by the app.
   Enable `EXPO_PUBLIC_ANDROID_PUSH_ENABLED=true` for private testing only after
   the backend deployment; complete the APK device checks before inviting external
   testers. All `EXPO_PUBLIC_*` values are readable from the installed app; none
   are secrets.
   Create an EAS **file** environment variable named `GOOGLE_SERVICES_JSON`
   containing the downloaded Android `google-services.json` for each EAS
   environment used by Android builds (including `preview` and `development`).
   The build hook copies that file into the tracked native project's expected
   location; builds fail explicitly if the variable is missing. For iOS builds,
   provide `GOOGLE_SERVICES_PLIST` as a file variable in the matching EAS
   environment. Do not commit these files or paste their contents into logs.
   These settings do not make client configuration secret in a built app.
2. Set up Android signing in your local terminal:

   ```bash
   npx eas-cli credentials:configure-build --platform android --profile preview
   ```

   If no release keystore exists, let EAS generate one; reuse it for subsequent
   preview builds. Preserve secure access to it and never commit keystores,
   `credentials.json` or passwords. EAS injects release signing on its build
   worker. A raw local Gradle release is unsigned without separate signing setup;
   it no longer silently uses the public development keystore.
3. Start the cloud build:

   ```bash
   npm run eas:build:android:preview
   ```

   Download the resulting **APK**, not an AAB, and save it locally as
   `spackl-preview.apk`. Do not commit the binary.

The native Android project is tracked, so EAS uses it rather than automatically
regenerating it from `app.config.js`. Keep native resources/configuration in sync
when changing Expo configuration. The selected adaptive icon has been generated
into Android's launcher resources. Do not run `npm run prebuild` casually: that
script uses `--clean` and replaces native projects.

**Signing and installation safety**

A newly generated release key differs from the current development install's
certificate. Android will reject an in-place update with a different signature.
Do **not** automatically uninstall the existing app: that can lose local settings,
push consent and native-calendar reconciliation mappings. First test on a spare
device/emulator without an existing Spackl install, using disposable accounts and
a dedicated test calendar. Plan any existing-phone migration separately.
Adding the release certificate to Firebase/Google OAuth configuration and fixing
the existing Google sign-in error remain necessary before claiming Google login
works. Email/password testing does not verify Google login.

**Upload, then invite testers**

First verify cold launch without Metro, login, permissions, availability privacy,
invitation acceptance without duplicate native events, and push delivery/taps
using this actual APK. Complete the external-beta gates above before inviting
other people; a successful build does not provide App Check or restrict backend
access to invited testers.

In the Firebase console, open `spacklapp` > **App Distribution**, select the Android
app and click **Get started** if prompted. Create a tester group with alias
`android-alpha` and add only the intended testers. Then either upload the APK in
that console or run:

```bash
npx firebase appdistribution:distribute ./spackl-preview.apk \
  --project spacklapp \
  --app YOUR_FIREBASE_ANDROID_APP_ID \
  --groups android-alpha \
  --release-notes "Private Android alpha: calendar sharing and invitations."
```

Replace `YOUR_FIREBASE_ANDROID_APP_ID` with the Android App ID from Firebase
**Project settings > General > Your apps**, matching
`client_info.mobilesdk_app_id` for this package in `google-services.json`. It is
not the project ID, package name or Expo project ID. The command uploads the
release and notifies the selected group; do not run it before release approval.
Testers accept the invitation and install through Firebase's instructions.
Keep reusing the same signing key and incremented version codes for updates.

### Two-account device test run

Use **A = owner on the physical phone** and **B = recipient on a second phone or
Android emulator**. Sign in to different verified disposable Firebase accounts.
Enter credentials only in the app. Keep Metro running; with two devices attached,
every ADB command must include its device serial:

```bash
adb devices -l
adb -s PHONE_SERIAL reverse tcp:8081 tcp:8081
adb -s emulator-5554 reverse tcp:8081 tcp:8081
```

Replace `PHONE_SERIAL` and the emulator serial with the values reported by ADB.
Open the installed development client on both devices using the localhost server.
Do not overwrite an existing development installation with a phone-only ARM APK:
the emulator needs a compatible native build. An already installed compatible
development client can load the current JavaScript without rebuilding.

An emulator without a Google calendar account may have no writable calendar.
Before testing acceptance, provide a dedicated local **Spackl Beta Test** calendar
on that emulator, or configure a disposable native calendar account. Firebase
email/password sign-in alone does not create an Android calendar. Provisioning a
local calendar does not publish it or authorize anyone to read availability.

On both accounts, select **Check Verification**, enable contact discovery if off,
and add the other test account's exact verified email to a native test contact.
Refresh the app's contacts and use **Find Spackl contacts**. Both test contacts
must show **On Spackl**. Use only disposable events; never edit or delete real
events for these checks. Match the same instants across devices even if their
displayed time zones differ.

| Check | Actions | Required observation |
| --- | --- | --- |
| No grant | A creates a future one-hour event without invitees, publishes only its calendar with automatic updates off, and ensures B has no grant. B opens A's matched profile and View Shared Availability. | Access is unavailable; no Busy/Free intervals appear, even though A has published data. |
| Private sharing | A explicitly shares with B. B reopens availability. Use a distinctive test title, location, and notes on A. | The test interval is Busy. No title, location, notes, attendees, or native IDs appear. |
| Opt-in and foreground sync | While automatic updates are off, A moves the test event and reopens the app. Then A enables automatic updates and reopens again; B keeps its availability view open. | The first reopening does not republish. After opt-in, the busy interval moves without B pressing Refresh. |
| Unsaved selection | A changes a calendar checkbox without publishing, then reopens the app. | Automatic updates still use the last confirmed selection, not the unsaved checkbox change. |
| Invitation and deduplication | A adds B to the test event. B opens Invitations, selects Going, then repeats Going and restarts. | Exactly one matching native event exists on B. The emulator's local test calendar is usable. |
| Organizer edit/cancellation | A changes the invited event's title, time, and location. B reopens. A then deletes that disposable event and B reopens again. | The same native event updates, then disappears after cancellation. RSVP is not reset and no duplicate is created. |
| Live/background revocation | A revokes B while B's availability is open. Repeat after regranting, with B backgrounded before revocation. | The open view clears. Reopening, refreshing, or going offline cannot restore revoked intervals. |
| Offline/restart recovery | With a disposable grant restored, disconnect A's network during a change/sync, restore it, and repeat with an app restart. Keep USB forwarding distinct from internet connectivity. | Pending/waiting errors are visible; fresh data eventually arrives after reconnect. No empty/free publication or duplicate invitation event replaces failed work. |
| Account isolation | Restart both apps, then switch accounts on a device. | The signed-in account's settings persist; the other account's automatic selections and status do not carry over. |

Record **pass, fail, or not run** for each check and fix failures before beta.
Automated service/rules tests and a successful app launch do not count as passing
these device observations. Do not remove test contacts, calendars, events, or
grants until the run is complete; cleanup should target only the disposable
fixtures created for the run.

## Troubleshooting

- If the USB development app is not picking up JavaScript changes, confirm Metro is running on port 8081, restore USB forwarding, and reconnect explicitly to that server:
  ```bash
  curl --fail http://127.0.0.1:8081/status
  adb reverse tcp:8081 tcp:8081
  adb shell am start -W -a android.intent.action.VIEW \
    -d 'exp+spackl-app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081' \
    com.hammer.spacklapp
  ```
  Reopen the event after reconnecting. Do not save an unexpectedly blank form over an existing event. JavaScript-only changes do not require a native rebuild.
- If an Android emulator shows Firebase `auth/network-request-failed`, check
  its clock and DNS separately from Metro/USB forwarding. A connected development
  client or Android's validated-network indicator does not prove Firebase is reachable.
  `adb -s emulator-5554 shell ping -c 1 -W 3 identitytoolkit.googleapis.com`
  reporting `unknown host` identifies a DNS failure; an ICMP timeout alone does not.
  If the host reaches Firebase over HTTPS but the emulator cannot resolve it,
  restart only that emulator with explicit DNS servers permitted by your network,
  for example `emulator -avd YOUR_AVD -dns-server 8.8.8.8,8.8.4.4`.
  Restore its USB forwarding afterward, then use **Check Verification** to confirm
  an actual Firebase request succeeds. Do not wipe app data or redeploy rules
  to address a DNS failure.
- If contact loading reports that `getContactsAsync` imported from `expo-contacts` is deprecated, reload the current JavaScript bundle. Existing contact flows use `expo-contacts/legacy`, matching their API; the SDK's root export throws instead of running this legacy method. Tests reject accidental use of the root legacy method.
- If Android compilation reports Kotlin metadata incompatibility in the React Native or Expo Gradle plugins, use the Gradle wrapper version expected by the installed React Native tooling. The current wrapper is pinned to 9.3.1; upgrading Gradle independently to 9.7.1 introduces Kotlin libraries the plugin compiler cannot read. Do not bypass this with metadata-check suppression flags.
- If Expo cannot find a USB device even though `adb devices -l` lists it, use the device name shown by Expo with `npm run android -- --device <device-name>`, or omit `--device` when only one device is connected.
- If Google Sign-In returns `DEVELOPER_ERROR` (code 10), verify the Android OAuth client matches `com.hammer.spacklapp` and the certificate signing the installed build. For a local debug build, obtain its fingerprints with `keytool -list -v -keystore android/app/debug.keystore -storepass android -alias androiddebugkey`. Register the SHA-1/SHA-256 in the Firebase Android app settings, verify Google authentication is enabled and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is a Web OAuth client, then download an updated `google-services.json` and rebuild. EAS-signed and Play-signed builds can use different certificates and need their corresponding fingerprints registered too.
- If Android reports `spawn ~/Android/Sdk/platform-tools/adb ENOENT`, install Android SDK platform-tools, platform 36, build-tools 36.0.0, and NDK 27.1.12297006. Expo uses `ANDROID_HOME` (or `ANDROID_SDK_ROOT`), falling back to `~/Android/Sdk` on Linux. Check `~/Android/Sdk/platform-tools/adb version` and `adb devices -l` before running `npm run android`; a connected device or running emulator is still required.
- If Firestore reports `Missing or insufficient permissions`, deploy the checked-in rules to the configured Firebase project with `npm run firebase:deploy:rules`. The default Firebase CLI project in `.firebaserc` must match `EXPO_PUBLIC_FIREBASE_PROJECT_ID` in `.env`.
- If you encounter dependency or compatibility issues, ensure your dependencies match the versions in `package.json`.
- Clear caches with:
  ```bash
  npx expo start -c
  ```
- For web issues, ensure `react-native-web` and related packages are installed.
- For Firebase issues, check your `.env` configuration.

## Contributing

1. Fork the repository
2. Create a new branch (`git checkout -b feature/your-feature`)
3. Commit your changes
4. Push to your branch and open a Pull Request

## License

MIT

---

For more information, see the Expo and React Native documentation.