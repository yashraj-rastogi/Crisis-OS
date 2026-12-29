# Crisis OS engineering review • 29 December 2026

Base revision 0e6056b. Treat this as a prototype for supervised drills with synthetic data. No production dispatch integration or authenticated multi-role test has been verified.

## Phase 1 • Build and guest feedback

The base build failed on the unused Team screen and icon. The admin navigation now points to a registered, role-guarded page. The first-login testing default is guest. Existing accounts and server permissions are unchanged. Administrators still need a trusted provisioning process.

Run with Node 24 using `npm ci`, `npm run lint`, `node --test tests/*.test.mjs` and `npm run build`. The tests use fake storage and a fake Firestore writer. They check status confirmation, offline retries, session separation and failed commits. A server acknowledgement only means the write committed. It cannot establish that anyone has seen a request or dispatched help.

## Phase 2 • Identity and data boundaries (release blocker)

- Establish trusted role and organization assignment. Align application collection names and rules, particularly guestResponses. Enforce property membership and immutable ownership on the server. Test permitted and denied operations for all five roles and two isolated properties in the Firebase emulator.
- Reconcile anonymous sign-in, property lookup, profile loading and protected routes. Never overwrite a staff profile during a guest join. Preserve the room entered during registration through check-in and handoff. Verify after reload.
- Replace direct browser model calls with a controlled server integration. Keep a reviewed manual fallback and test with fictional reports.
- Define how responders receive a scoped, expiring read-only handoff. The public route currently depends on authenticated data reads.

## Phase 3 • Incident consistency

- Commit manager approval, activation, broadcast and timeline updates atomically with repeat-click and concurrent resolve tests.
- Distinguish registered guest counts from received responses. Confirm pending, need-help and unable-to-move counts against a known roster. Include stale and disconnected views.
- Check guest replay against resolved incidents, changed properties and simultaneous tabs. Confirm retention, cleanup and deduplication across browser restart. Do not claim guaranteed delivery.

## Phase 4 • Demonstration and portfolio

Record a fictitious hotel drill with separate guest, manager and responder sessions. Show a failed connection, pending submission, confirmed write, explicitly acknowledged human response and final handoff. Publish a verified demo URL, setup template, CI evidence and a short architecture note. Explain who built each part. For interviews, emphasize the distinction between sending a message, confirming storage and receiving human acknowledgement. Avoid claims of real-world deployments or emergency response outcomes without evidence.
