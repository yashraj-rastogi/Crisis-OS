import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore } from 'firebase-admin/firestore';

export const setUserRole = onCall({ region: 'asia-south1' }, async request => {
  const caller = request.auth;
  if (!caller || caller.token.firebase.sign_in_provider === 'anonymous') {
    throw new HttpsError('unauthenticated', 'Sign in with an administrator account.');
  }
  const { targetUid, role, orgId, propertyId } = request.data ?? {};
  if (![targetUid, orgId, propertyId].every(s => typeof s === 'string' && s && !s.includes('/'))
    || !['manager', 'staff', 'responder'].includes(role) || targetUid === caller.uid) {
    throw new HttpsError('invalid-argument', 'Invalid team assignment.');
  }
  const db = getFirestore();
  await db.runTransaction(async tx => {
    const target = db.collection('users').doc(targetUid);
    const [admin, property, member] = await tx.getAll(db.collection('users').doc(caller.uid),
      db.collection('properties').doc(propertyId), target);
    const profile = member.data();
    if (admin.get('role') !== 'org_admin' || admin.get('orgId') !== orgId
      || property.get('orgId') !== orgId || !profile || profile.uid !== targetUid
      || !profile.email || 'joinCode' in profile || profile.role === 'org_admin'
      || (profile.orgId !== null && profile.orgId !== orgId)) {
      throw new HttpsError('permission-denied', 'Assignment unavailable.');
    }
    tx.update(target, { role, orgId, propertyId });
  });
  return { success: true };
});
