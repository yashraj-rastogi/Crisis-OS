// Run only against a fresh local Firestore emulator with firestore.rules loaded.
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as firestore from 'firebase/firestore';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, collection, query, where,
  getDocFromServer as read, getDocsFromServer as list, setDoc, updateDoc,
  serverTimestamp, writeBatch, setLogLevel } from 'firebase/firestore';

const projectId = 'demo-crisis';
const apps = [];
setLogLevel('silent');
function client(uid, anonymous = false) {
  const app = initializeApp({ projectId }, uid);
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080, uid ? { mockUserToken: {
    sub: uid, email: uid + '@example.test',
    firebase: { sign_in_provider: anonymous ? 'anonymous' : 'password', identities: {} },
  }} : {});
  return db;
}
const deny = promise => assert.rejects(promise, { code: 'permission-denied' });
const rows = (db, path, field, value) => query(collection(db, path), where(field, '==', value));
async function seed(path, data) {
  const fields = Object.fromEntries(Object.entries(data).map(([k,v]) => [k, typeof v === 'string' ? { stringValue: v } : v]));
  const result = await fetch('http://127.0.0.1:8080/v1/projects/demo-crisis/databases/(default)/documents/' + path,
    { method: 'PATCH', headers: { authorization: 'Bearer owner' }, body: JSON.stringify({ fields }) });
  assert.ok(result.ok, await result.text());
}

try {
  const admin = client('admin'), manager = client('manager'), staff = client('staff');
  const guest = client('guest', true), responder = client('responder'), other = client('other');
  const scope = { orgId: 'org', propertyId: 'hotel' };
  for (const uid of ['admin','other']) {
    const orgId = uid === 'admin' ? 'org' : 'elsewhere';
    await seed('users/' + uid, { uid, role: 'org_admin', orgId });
    const batch = writeBatch(uid === 'admin' ? admin : other);
    const propertyId = uid === 'admin' ? 'hotel' : 'hostel';
    const joinCode = uid === 'admin' ? 'ABC234' : 'DEF456';
    batch.set(doc(uid === 'admin' ? admin : other, 'properties', propertyId), { orgId, joinCode, isActive: true });
    batch.set(doc(uid === 'admin' ? admin : other, 'guestAccess', joinCode), { orgId, propertyId });
    await batch.commit();
  }
  await deny(read(doc(other, 'properties/hotel')));
  for (const [uid, db] of Object.entries({ manager, staff, responder })) {
    const ref = doc(db, 'users', uid);
    await setDoc(ref, { uid, role: 'guest', email: uid + '@example.test', orgId: null, propertyId: null });
    await deny(updateDoc(ref, { role: 'org_admin' }));
    await updateDoc(doc(admin, 'users', uid), { ...scope, role: uid });
    await deny(updateDoc(doc(other, 'users', uid), { orgId: 'elsewhere', propertyId: 'hostel' }));
  }
  await deny(read(doc(client(null), 'guestAccess/ABC234')));
  await deny(list(collection(guest, 'guestAccess')));
  assert.deepEqual((await read(doc(guest, 'guestAccess/ABC234'))).data(), scope);
  const profile = { ...scope, role: 'guest', uid: 'guest', email: '', joinCode: 'ABC234', roomId: '204', displayName: 'Sam' };
  await deny(setDoc(doc(guest, 'users/guest'), { ...profile, joinCode: 'INVALID' }));
  await setDoc(doc(guest, 'users/guest'), profile);
  assert.equal((await read(doc(guest, 'users/guest'))).data().roomId, '204');
  await deny(updateDoc(doc(admin, 'users/guest'), { role: 'staff' }));
  await deny(updateDoc(doc(guest, 'users/guest'), { role: 'manager' }));
  await list(rows(admin, 'users', 'propertyId', 'hotel'));
  const path = 'incidents/fire';
  await setDoc(doc(staff, path), { propertyId: 'hotel', state: 'draft', aiOutput: {staffChecklist:['Review']}, createdBy: 'staff', createdByRole: 'staff' });
  await deny(read(doc(guest, path)));
  await deny(updateDoc(doc(staff, path), { state: 'active' }));
  const modules = {
    'firebase/firestore': firestore,
    '@/services/firebase': { db: manager },
    '@/lib/constants': { COLLECTIONS: { CHECKLISTS: 'checklists', INCIDENTS: 'incidents', BROADCASTS: 'broadcasts', TIMELINE: 'timeline' } },
  };
  const source = readFileSync('src/services/broadcast.service.ts', 'utf8');
  const service = {};
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  new Function('exports','require',js.outputText)(service, name => modules[name]);
  const params = { incidentId: 'fire', propertyId: 'hotel', scope: 'all', sentBy: 'manager',
    sentByRole: 'manager', messageEn: 'Edited drill alert', messageHi: 'अभ्यास' };
  const race = async state => {
    const results = await Promise.allSettled([1,2].map(() => service.publishTransition(params, state)));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, String(results[0].reason));
    assert.equal((await read(doc(guest, 'guestAlerts/fire'))).data().state, state);
  };
  await deny(updateDoc(doc(manager, path), { state: 'active' }));
  await updateDoc(doc(manager,path), {draftMessage:{en:'Reviewed',hi:''}, draftRevision:1});
  await assert.rejects(service.createBroadcast(params), /Draft changed/);
  params.draftRevision = 1;
  await race('active');
  const task = doc(staff, 'checklists/fire_staff_0');
  assert.equal((await read(task)).data().task,'Review');
  await deny(updateDoc(task,{task:'Replace'}));
  await updateDoc(task,{isComplete:true,completedAt:serverTimestamp()});
  assert.equal((await read(doc(guest, 'guestAlerts/fire'))).data().messageEn, params.messageEn);
  await deny(read(doc(other, 'guestAlerts/fire')));
  await list(query(rows(manager,'users','propertyId','hotel'),where('role','==','guest')));
  await deny(read(doc(other, path)));
  await deny(read(doc(guest, path)));
  assert.equal((await list(query(rows(guest, 'guestAlerts', 'propertyId', 'hotel'), where('state','==','active')))).size, 1);
  const ref = doc(guest, 'guestResponses/fire_guest');
  assert.equal((await read(ref)).exists(), false);
  const response = { id: ref.id, incidentId: 'fire', propertyId: 'hotel', guestUid: 'guest', guestName: 'Sam',
    roomLabel: '204', floorLabel: 'Unknown', status: 'safe', updatedAt: serverTimestamp(), respondedAt: serverTimestamp() };
  await deny(setDoc(ref, { ...response, roomLabel: '101' }));
  const batch = writeBatch(guest);
  const bump = b => b.update(doc(guest,path), {reportVersion:firestore.increment(1)});
  const report = data => bump(writeBatch(guest).set(ref,data)).commit();
  await deny(setDoc(ref,response));
  await deny(report({...response, note: 'a'.repeat(121)}));
  await deny(updateDoc(doc(guest,path), {reportVersion:firestore.increment(1)}));
  bump(batch);
  batch.set(ref, response);
  batch.set(doc(guest, 'timeline/event'), { actorUid: 'guest', actorRole: 'guest', type: 'guest_response',
    incidentId: 'fire', metadata: { status: 'safe', roomLabel: '204' }, timestamp: serverTimestamp(),
    message: 'Guest Sam (204) reported: safe' });
  await batch.commit();
  await deny(updateDoc(ref, { acknowledgedAt: serverTimestamp(), acknowledgedBy: 'guest' }));
  await deny(updateDoc(doc(manager, ref.path), { acknowledgedAt: serverTimestamp(), acknowledgedBy: 'manager' }));
  await report({ ...response, status: 'need_help' });
  await deny(updateDoc(doc(staff, ref.path), { acknowledgedAt: serverTimestamp(), acknowledgedBy: 'staff' }));
  await updateDoc(doc(manager, ref.path), { acknowledgedAt: serverTimestamp(), acknowledgedBy: 'manager' });
  await report({ ...response, acknowledgedAt: null, acknowledgedBy: null });
  assert.equal((await read(ref)).data().acknowledgedBy, null);
  await setDoc(doc(guest, 'users/guest'), { ...profile, orgId: 'elsewhere', propertyId: 'hostel', joinCode: 'DEF456' });
  await deny(setDoc(ref, response));
  await deny(read(doc(guest, 'guestAlerts/fire')));
  await setDoc(doc(guest, 'users/guest'), profile);
  const board = db => list(rows(db, 'guestResponses', 'incidentId', 'fire'));
  assert.equal((await board(manager)).size, 1);
  await deny(board(guest));
  await deny(board(responder));
  await seed('handoffs/fire', { incidentId: 'fire', propertyId: 'hotel',
    generatedAt: { timestampValue: '2000-01-01T00:00:00Z' } });
  await deny(read(doc(responder, 'handoffs/fire')));
  await deny(board(responder));
  await setDoc(doc(manager, 'handoffs/fire'), { ...scope, incidentId: 'fire', generatedAt: serverTimestamp() });
  await read(doc(responder, 'handoffs/fire'));
  await board(responder);
  await deny(updateDoc(doc(responder, path), { state: 'resolved' }));
  params.closure = {version:2,outstanding:[ref.id],reason:'Transferred'};
  await assert.rejects(service.publishTransition(params,'resolved'), /Reports changed/);
  params.closure.version = 3;
  await race('resolved');
  await deny(updateDoc(task,{isComplete:false,completedAt:null}));
  await deny(report(response));
  await deny(setDoc(doc(staff,'timeline/late'), {actorUid:'staff',actorRole:'staff',
    type:'staff_update', incidentId:'fire', timestamp:serverTimestamp(), message:'Too late'}));
  const closed = (await read(doc(manager,path))).data();
  assert.deepEqual(closed.closure, {...params.closure, uid:'manager'});
  assert.equal((await read(doc(guest,'guestAlerts/fire'))).data().closure, undefined);
  await assert.rejects(service.createBroadcast(params));
  assert.equal((await read(doc(manager, path))).data().state, 'resolved');
  assert.equal((await list(rows(manager, 'broadcasts','incidentId','fire'))).size, 2);
  assert.equal((await list(rows(manager, 'timeline','incidentId','fire'))).size, 5);
  await deny(board(responder));
  await deny(setDoc(ref, response));
  console.log('Access checks passed for five roles across two organizations.');
} finally {
  await Promise.all(apps.map(app => deleteApp(app)));
}
