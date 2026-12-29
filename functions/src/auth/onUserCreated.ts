import { user } from 'firebase-functions/v1/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

// A delayed Auth event must not undo a join or an administrator's assignment.
export const onUserCreated = user().onCreate(async account => {
  if (!account.email) return;
  const db = getFirestore();
  const ref = db.collection('users').doc(account.uid);
  await db.runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return;
    tx.create(ref, {
      uid: account.uid, email: account.email, displayName: account.displayName ?? '',
      role: 'guest', orgId: null, propertyId: null, joinedAt: FieldValue.serverTimestamp(),
    });
  });
});
