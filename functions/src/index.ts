// ============================================================
// Crisis OS — Cloud Functions Entry Point
// ============================================================

import { initializeApp } from 'firebase-admin/app';

initializeApp();

// BE-01: Auth triggers + role management
export { onUserCreated } from './auth/onUserCreated';
export { setUserRole } from './auth/setUserRole';

export { incidentAssistant } from './incidentAssistant';
