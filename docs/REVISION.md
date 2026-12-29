# Crisis OS engineering review • 29 December 2026

Base revision 0e6056b. Treat this as a prototype for supervised drills with synthetic data. No production dispatch integration or authenticated multi-role test has been verified.

## Phase 1 • Build and guest feedback

The base build failed on the unused Team screen and icon. The admin navigation now points to a registered, role-guarded page. The first-login testing default is guest. Existing accounts and server permissions are unchanged. Administrators still need a trusted provisioning process.

Run with Node 24 using `npm ci`, `npm run lint`, `node --test tests/*.test.mjs` and `npm run build`. The tests use fake storage and a fake Firestore writer. They check status confirmation, offline retries, session separation and failed commits. A server acknowledgement only means the write committed. It cannot establish that anyone has seen a request or dispatched help.

## Phase 2 • Identity and data boundaries

The client signs in anonymously before reading a single guestAccess document by code. The profile stores the guest's self-reported room label in roomId. It does not establish verified occupancy. A new sign-in with an email starts unassigned. An administrator can assign staff, manager or responder access using a verified UID. A responder needs a same-property account and a generated handoff. Server reads expire 60 minutes after generation or when the incident leaves the active state. Renewal reuses the URL. Previously viewed data cannot be recalled.

### Local verification

Start a fresh emulator using `java -jar cloud-firestore-emulator-v1.19.8.jar --host 127.0.0.1 --port 8080 --project_id demo-crisis --rules firestore.rules`. Run `node tests/access.emulator.mjs` in another terminal. It uses synthetic Firebase identities and fixtures on loopback. Restart the emulator between runs. Test full QR join, page reload, room display and handoff with separate browser sessions before rollout.

### Before deployment

1. Review all historical memberships and privileged profiles against trusted records. Earlier rules allowed self-assignment. Provision the first verified administrator in a trusted environment with matching uid, role org_admin, email, orgId and propertyId. Use explicit nulls for both IDs if setup is pending.
2. Enable anonymous sign-in in staging. For each legacy active property, create guestAccess/{joinCode} containing only propertyId and orgId matching the property. Resolve duplicate or previously disclosed codes by issuing new codes and replacing QR signs. Have existing anonymous guests rejoin. New properties create the lookup atomically.
3. Coordinate client and rule deployment in staging. Verify guestResponses collection names, indexes and error handling. Review incident contents before using any personal data. Guests now read guestAlerts instead of internal incident documents. Add rate limiting and move browser model calls behind an authenticated service before production.

## Phase 3 • Incident consistency

Approval and resolution each use a Firestore transaction. It commits the state, broadcast, guest alert and two timeline records together. The emulator exercises racing submissions, direct state writes, resolution, property changes and guest access to published messages. A successful commit records publication in the app. Receipt and human acknowledgement remain unverified.

Only property-wide publication is enabled. Floor and staff-only targeting require independently enforced audience membership. Before upgrading an existing installation, finish active drills or migrate active alerts to guestAlerts with reviewed text. Coordinate the client and rules rollout. Legacy clients and missing alert documents can otherwise leave guests without current messages.

The dashboard counts current guest profiles. Pending means registered IDs without a recorded status for the incident. Reports from former members remain in the response totals. Profiles do not measure occupancy, unique people or online presence. Stale registrations need a checkout and retention policy. Managers can read guest profiles for their assigned property. Handoffs are snapshots from separate server reads.

Offline retries use Web Locks when supported. Denied writes stay visibly rejected until manually replaced. Local storage persists across reloads and still requires a retention policy. The simulated two-tab test does not establish exactly-once delivery after a browser crash or on browsers without Web Locks.

## Phase 4 • Demonstration and portfolio

Record a fictitious hotel drill with separate guest, manager and responder sessions. Show a failed connection, pending submission, confirmed write, explicitly acknowledged human response and final handoff. Publish a verified demo URL, setup template, CI evidence and a short architecture note. Explain who built each part. For interviews, emphasize the distinction between sending a message, confirming storage and receiving human acknowledgement. Avoid claims of real-world deployments or emergency response outcomes without evidence.
