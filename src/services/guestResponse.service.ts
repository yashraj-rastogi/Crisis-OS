// ============================================================
// Crisis OS — Guest Response Service (BE-06)
// Handles guest check-in status submissions and provides
// realtime aggregate subscriptions for the Live Response Board.
// ============================================================

import {
  collection,
  doc,
  writeBatch,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '@/services/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { COLLECTIONS } from '@/lib/constants';
import type { GuestResponse, GuestStatus } from '@/lib/types';
import type { Delivery } from './delivery';

// ── Submit / Update Guest Response ────────────────────────────

export interface SubmitResponseParams {
  incidentId: string;
  propertyId: string;
  guestUid: string;
  guestName: string;
  roomLabel: string;
  floorLabel: string;
  zone?: string;
  status: GuestStatus;
  note?: string;
}

const OFFLINE_QUEUE_KEY = 'crisis_os_offline_responses';

/**
 * Upserts a guest response doc (one per guest per incident).
 * Uses guestUid + incidentId as a deterministic doc ID.
 * Supports offline queuing if navigator.onLine is false.
 */
function sameResponse(a: SubmitResponseParams, b: SubmitResponseParams) {
  return a.guestUid === b.guestUid && a.incidentId === b.incidentId;
}

function readQueue(): SubmitResponseParams[] {
  return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
}

export async function submitGuestResponse(params: SubmitResponseParams): Promise<Delivery> {
  if (params.guestUid !== auth.currentUser?.uid) throw Error('Session changed');
  const queue = readQueue();
  if (!navigator.onLine || queue.some(item => sameResponse(item, params))) {
    const next = queue.filter(item => !sameResponse(item, params));
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify([...next, params]));
    if (navigator.onLine) {
      await flushOfflineQueue();
      if (!queuedResponse(params.incidentId, params.guestUid)) return 'confirmed';
    }
    return 'queued';
  }
  await commitResponse(params);
  return 'confirmed';
}

async function commitResponse(params: SubmitResponseParams) {
  const { incidentId, guestUid, ...rest } = params;

  // Deterministic ID = no duplicates per guest per incident
  const docId = `${incidentId}_${guestUid}`;
  const responseRef = doc(db, COLLECTIONS.GUEST_RESPONSES, docId);

  const batch = writeBatch(db);
  batch.set(
    responseRef,
    {
      id:          docId,
      incidentId,
      guestUid,
      respondedAt: serverTimestamp(),
      updatedAt:   serverTimestamp(),
      ...rest,
    },
    { merge: true },
  );

  // Timeline event
  const event = doc(collection(db, COLLECTIONS.TIMELINE));
  batch.set(event, {
    id: event.id,
    timestamp: serverTimestamp(),
    incidentId,
    type: 'guest_response',
    actorUid: guestUid,
    actorRole: 'guest',
    message: `Guest ${rest.guestName} (${rest.roomLabel}) reported: ${rest.status}`,
    metadata: { status: rest.status, roomLabel: rest.roomLabel },
  });
  await batch.commit();
}

export function queuedResponse(incidentId: string, guestUid: string) {
  return readQueue().find(item => item.incidentId === incidentId && item.guestUid === guestUid);
}

let syncing: Promise<void> | undefined;
async function replay() {
  for (const item of readQueue()) {
    if (!navigator.onLine || item.guestUid !== auth.currentUser?.uid) continue;
    const latest = queuedResponse(item.incidentId, item.guestUid);
    if (!latest) continue;
    try {
      await commitResponse(latest);
      // Keep pending records durable until both Firestore writes commit.
      const next = readQueue().filter(row => JSON.stringify(row) !== JSON.stringify(latest));
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event('crisis-response-sync'));
    } catch {
      console.warn('Guest status still pending');
    }
  }
}

export function flushOfflineQueue() {
  syncing ??= replay().finally(() => { syncing = undefined; });
  return syncing;
}

if (typeof window !== 'undefined') {
  const resume = () => { void flushOfflineQueue().catch(() => console.warn('Queue unavailable')); };
  window.addEventListener('online', resume);
  onAuthStateChanged(auth, account => { if (account) resume(); });
}

// ── Realtime Aggregate Subscription ──────────────────────────

export interface ResponseAggregates {
  safe: number;
  needHelp: number;
  unableToMove: number;
  pending: number;
  total: number;
  responses: GuestResponse[];
}

/**
 * Subscribes to all guest responses for an incident.
 * Computes live aggregate counts and returns the full list.
 * Returns an unsubscribe function.
 */
export function subscribeToResponseAggregates(
  incidentId: string,
  callback: (agg: ResponseAggregates) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.GUEST_RESPONSES),
    where('incidentId', '==', incidentId),
  );

  return onSnapshot(q, (snap) => {
    const responses: GuestResponse[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id:           d.id,
        incidentId:   data.incidentId,
        propertyId:   data.propertyId,
        guestUid:     data.guestUid,
        guestName:    data.guestName,
        roomLabel:    data.roomLabel,
        floorLabel:   data.floorLabel,
        zone:         data.zone,
        status:       data.status as GuestStatus,
        note:         data.note,
        respondedAt:  data.respondedAt?.toDate?.() ?? new Date(),
        updatedAt:    data.updatedAt?.toDate?.() ?? new Date(),
      } satisfies GuestResponse;
    });

    const agg: ResponseAggregates = {
      safe:         responses.filter((r) => r.status === 'safe').length,
      needHelp:     responses.filter((r) => r.status === 'need_help').length,
      unableToMove: responses.filter((r) => r.status === 'unable_to_move').length,
      pending:      responses.filter((r) => r.status === 'pending').length,
      total:        responses.length,
      responses,
    };

    callback(agg);
  }, onError);
}
