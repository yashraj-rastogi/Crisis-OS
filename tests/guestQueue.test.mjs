import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Use the real service with isolated browser storage and a fake batch writer.
function setup(storage = new Map(), locks) {
  const commits = [];
  const auth = { currentUser: { uid: 'alice' } };
  const navigator = { onLine: false, locks };
  const backend = { reject: false };
  const firestore = {
    collection: (_db, key) => key,
    doc: (db, key, id) => ({ key: key ?? db, id: id ?? 'event' }),
    serverTimestamp: () => 'server-time',
    increment: n => n,
    writeBatch: () => {
      const writes = [];
      return {
        update: (ref, fields) => writes.push([ref, fields]),
        set: (ref, fields) => writes.push([ref, fields]),
        commit: async () => {
          if (backend.denied) throw { code: 'permission-denied' };
          if (backend.reject) throw Error('offline');
          commits.push(writes);
        },
      };
    },
  };
  const modules = {
    'firebase/firestore': firestore,
    'firebase/auth': { onAuthStateChanged() {} },
    '@/services/firebase': { auth, db: {} },
    '@/lib/constants': { COLLECTIONS: { GUEST_RESPONSES: 'guestResponses', TIMELINE: 'timeline' } },
  };
  const source = readFileSync(new URL('../src/services/guestResponse.service.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const service = {};
  runInNewContext(outputText, {
    exports: service, require: name => modules[name], navigator, Event,
    window: { addEventListener() {}, dispatchEvent() {} },
    localStorage: { getItem: key => storage.get(key), setItem: (key, data) => storage.set(key, data) },
  });
  return { service, auth, navigator, backend, commits };
}

const request = {
  incidentId: 'drill', guestUid: 'alice', propertyId: 'test',
  guestName: 'Test', roomLabel: '204', floorLabel: '2', status: 'need_help',
};

test('failed replay retains latest status and cannot send as a different guest', async () => {
  const { service, navigator, auth, backend, commits } = setup();
  assert.equal(await service.submitGuestResponse(request), 'queued');
  await service.submitGuestResponse({ ...request, status: 'unable_to_move' });
  navigator.onLine = true;
  auth.currentUser.uid = 'bob';
  await service.flushOfflineQueue();
  assert.equal(commits.length, 0);
  auth.currentUser.uid = 'alice';
  backend.reject = true;
  await service.flushOfflineQueue();
  assert.equal(service.queuedResponse('drill', 'alice').status, 'unable_to_move');
  backend.reject = false;
  await Promise.all([service.flushOfflineQueue(), service.flushOfflineQueue()]);
  assert.equal(commits.length, 1);
  assert.equal(commits[0].length, 3);
  assert.equal(commits[0][0][1].status, 'unable_to_move');
  assert.equal(commits[0][1][1].type, 'guest_response');
  assert.equal(service.queuedResponse('drill', 'alice'), undefined);
});

test('online failure is never returned as confirmed', async () => {
  const { service, navigator, backend } = setup();
  navigator.onLine = true;
  backend.reject = true;
  await assert.rejects(service.submitGuestResponse(request));
  backend.reject = false;
  assert.equal(await service.submitGuestResponse(request), 'confirmed');
});

test('denied offline updates remain visibly rejected and stop automatic retries', async () => {
  const { service, navigator, backend, commits } = setup();
  await service.submitGuestResponse(request);
  navigator.onLine = true;
  backend.denied = true;
  await service.flushOfflineQueue();
  assert.equal(service.queuedResponse('drill', 'alice').rejected, true);
  backend.denied = false;
  await service.flushOfflineQueue();
  assert.equal(commits.length, 0);
  assert.equal(await service.submitGuestResponse(request), 'confirmed');
  assert.equal(commits.length, 1);
});

test('two tabs replaying persisted storage commit only one batch with Web Locks', async () => {
  const storage = new Map();
  let tail = Promise.resolve();
  const locks = { request(_key, run) { return tail = tail.then(run); } };
  await setup(storage, locks).service.submitGuestResponse(request);
  const tabs = [setup(storage, locks), setup(storage, locks)];
  await Promise.all(tabs.map(tab => {
    tab.navigator.onLine = true;
    return tab.service.flushOfflineQueue();
  }));
  assert.equal(tabs.flatMap(tab => tab.commits).length, 1);
});
