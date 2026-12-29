import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Use the real service with isolated browser storage and a fake batch writer.
function setup() {
  const storage = new Map();
  const commits = [];
  const auth = { currentUser: { uid: 'alice' } };
  const navigator = { onLine: false };
  const backend = { reject: false };
  const firestore = {
    collection: (_db, key) => key,
    doc: (db, key, id) => ({ key: key ?? db, id: id ?? 'event' }),
    serverTimestamp: () => 'server-time',
    writeBatch: () => {
      const writes = [];
      return {
        set: (ref, fields) => writes.push([ref, fields]),
        commit: async () => {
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
  assert.equal(commits[0].length, 2);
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
