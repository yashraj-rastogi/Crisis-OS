# Crisis OS

A mobile-first prototype for supervised hospitality drills. A manager reviews a property-wide alert, a guest checks in, and a signed-in responder opens a time-limited handoff. Use fictional data. Crisis OS does not dispatch emergency services.

## What the drill demonstrates

1. A guest opens a property link, joins with a six-character code and enters room 204. Reloading restores their anonymous session.
2. A manager edits a fictional draft. Publication commits the alert, incident transition and timeline records together. Guest clients read the published message rather than internal reports.
3. The guest checks in, loses connectivity, then requests help. The browser distinguishes a locally queued update from a server-confirmed write.
4. A manager acknowledges the request. The guest sees that someone reviewed it. A new check-in clears that acknowledgement.
5. A responder signs in with a property-assigned account. The manager resolves the drill. Responder reads end at resolution or 60 minutes from handoff generation, whichever comes first.

## Run the checks

Use Node 24, Java 21, npm and a local Chromium or Chrome binary. Run from the repository root. No cloud credentials or Gemini key are needed for the tests.

```bash
npm ci
npm --prefix functions ci
npm --prefix functions run build
npm run lint
node --test tests/*.test.mjs
npm run build
```

For local integration checks on Linux or macOS, install the testing tools outside the project. Set CHROMIUM_PATH to your Chrome executable. Each emulator command starts with a fresh database.

```bash
TOOLS="$(mktemp -d)"
npm install --prefix "$TOOLS" firebase-tools@13.35.1 playwright-core@1.52.0
export PATH="$TOOLS/node_modules/.bin:$PATH"
export NODE_PATH="$TOOLS/node_modules"
export CHROMIUM_PATH=/usr/bin/chromium
firebase emulators:exec --only firestore --project demo-crisis 'node tests/access.emulator.mjs'
firebase emulators:exec --only auth,firestore --project demo-crisis 'node tests/drill.cjs'
```

The browser drill seeds a draft and fictional identities, starts Vite on port 5173 and runs three separate mobile browser sessions. It tests a join URL, not physical camera scanning. To capture the checkpoints, set DRILL_CAPTURE to a temporary output directory. The script blocks external browser traffic. For manual development, copy .env.example to .env.local, start the Auth and Firestore emulators with project demo-crisis and run npm run dev. An empty emulator has no properties or team accounts.

## Architecture and permissions

React, TypeScript and Vite serve the client. Firebase Auth identifies users. Firestore rules check organization, property and role. Transactions enforce draft → active → resolved. The live board compares guest registrations with recorded responses. Registration is self-reported and does not measure physical occupancy.

| Account | Capabilities |
| --- | --- |
| Organization admin | Set up properties, layouts, join codes and verified team members |
| Manager | Publish alerts, review check-ins, acknowledge requests, generate handoffs and resolve incidents |
| Staff | Report incidents and view assigned property operations |
| Guest | Read property alerts and update their own check-in |
| Responder | View the assigned property's active handoff and related reports during its access window |

The optional incidentAssistant callable reads the report server-side, checks membership and incident state, and limits request frequency. Model output is a draft for human review. With the assistant disabled or unavailable, the app uses local templates. The local browser drill exercises manual publication without contacting a model.

## Staging checklist

- Follow the [migration and verification notes](docs/REVISION.md) before changing rules. Review historical administrator accounts and stale guest profiles. Finish existing drills or migrate their alerts.
- Use an isolated Firebase project. Enable anonymous and email/password authentication, then configure any additional sign-in providers. Set the six Firebase web configuration variables from [.env.example](.env.example) and disable the emulator flag for staging.
- Apply the default Firestore database rules and indexes in staging. Verify that indexes finish building. Review any existing deployed functions and update the auth trigger and role callable together with the rules.
- Keep VITE_ENABLE_ASSISTANT false unless the authenticated incidentAssistant function has been deployed in asia-south1 with GEMINI_API_KEY in Firebase Secret Manager. Rotate any model key previously bundled in a client. Review data retention, provider terms and cost controls before enabling it.
- Build the frontend and serve dist using Firebase Hosting or the included Vercel SPA rewrite. Check direct links and reloads after a service worker update. Repeat the drill against staging with fictional data.

See [engineering review](docs/REVISION.md), [project references](references/) and [contributor instructions](AGENTS.md). The repository's original design material describes intended features. The checks above define the verified demonstration scope.

## License

This project is private and not licensed for public distribution.
