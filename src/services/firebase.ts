// ============================================================
// Crisis OS — Firebase Initialization
// ============================================================

import { initializeApp, getApps, getApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';

const drill = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === 'true';
const firebaseConfig = drill ? {
  apiKey: 'demo-only', projectId: 'demo-crisis', authDomain: 'localhost',
  appId: '1:123:web:drill',
} : {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};

// Prevent duplicate initialization in dev hot-reload
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth     = getAuth(app);
export const db       = getFirestore(app);
export const functions = getFunctions(app, 'asia-south1');
export const googleProvider = new GoogleAuthProvider();

if (drill && !import.meta.hot?.data.connected) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  if (import.meta.hot) import.meta.hot.data.connected = true;
}

export default app;
