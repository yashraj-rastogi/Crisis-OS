// ============================================================
// Crisis OS — Broadcast Service (BE-05)
// Creates broadcast messages scoped by audience and updates
// incident state to active.
// ============================================================

import {
  collection,
  runTransaction,
  doc,
  serverTimestamp,
  query,
  where,
  getDocs,
} from 'firebase/firestore';
import { db } from '@/services/firebase';
import { COLLECTIONS } from '@/lib/constants';
import type { BroadcastMessage, BroadcastScope, Role } from '@/lib/types';


// ── Types ─────────────────────────────────────────────────────

export interface CreateBroadcastParams {
  incidentId: string;
  propertyId: string;
  draftRevision?: number;
  closure?: { reason: string; outstanding: string[]; version: number };
  scope: BroadcastScope;
  messageEn: string;
  messageHi?: string;
  targetFloorId?: string;
  targetZone?: string;
  sentBy: string; // manager uid
  sentByRole: Role;
}

// ── Create Broadcast ─────────────────────────────────────────

export async function createBroadcast(params: CreateBroadcastParams) {
  return publishTransition(params, 'active');
}

export async function publishTransition(params: CreateBroadcastParams, state: 'active' | 'resolved') {
  const { incidentId, propertyId, scope, sentBy, sentByRole } = params;
  if (scope !== 'all' || !params.messageEn.trim()) throw Error('A property-wide message is required.');
  const previous = state === 'active' ? 'draft' : 'active';
  const key = incidentId + '_' + state;
  const ref = doc(db, COLLECTIONS.INCIDENTS, incidentId);
  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    const current = snap.data();
    if (!current || current.propertyId !== propertyId || current.state !== previous) {
      throw Error('Incident state changed. Refresh before continuing.');
    }
    if (state === 'active') {
      if ((params.draftRevision ?? 0) !== (current.draftRevision ?? 0))
        throw Error('Draft changed. Reopen the draft before publishing.');
      const tasks: unknown = current.aiOutput?.staffChecklist;
      if (Array.isArray(tasks)) tasks.forEach((task, index) => {
        if (typeof task !== 'string' || !task.trim()) return;
        const id = incidentId + '_staff_' + index;
        tx.set(doc(db, COLLECTIONS.CHECKLISTS, id), {
          id, incidentId, task, assignedTo: 'staff', isComplete: false,
          isBlocked: false, createdAt: serverTimestamp(),
        });
      });
    } else if (!params.closure?.reason.trim() || params.closure.version !== (current.reportVersion ?? 0)) {
      throw Error('Reports changed. Review again before resolving.');
    }
    const message = {
      incidentId, propertyId, scope, sentBy, state, type: current.type ?? 'other',
      floorId: current.location?.floorId ?? null, sentAt: serverTimestamp(),
      messageEn: params.messageEn.trim(), messageHi: params.messageHi?.trim() || null,
    };
    tx.update(ref, {
      state, broadcastSentAt: serverTimestamp(), broadcastScope: scope,
      ...(state === 'resolved' ? { resolvedAt: serverTimestamp(), closure: { ...params.closure, uid: sentBy } } : {}),
    });
    tx.set(doc(db, COLLECTIONS.BROADCASTS, key), message);
    tx.set(doc(db, 'guestAlerts', incidentId), message);
    const actor = { incidentId, actorUid: sentBy, actorRole: sentByRole, timestamp: serverTimestamp() };
    tx.set(doc(db, COLLECTIONS.TIMELINE, key), {
      ...actor, id: key, type: state === 'active' ? 'manager_approved' : 'incident_resolved',
      message: 'Incident moved to ' + state,
    });
    tx.set(doc(db, COLLECTIONS.TIMELINE, key + '_broadcast'), {
      ...actor, id: key + '_broadcast', type: 'broadcast_sent',
      message: 'Property alert published', metadata: { broadcastId: key, scope },
    });
    return key;
  });
}

// ── Read Broadcasts ───────────────────────────────────────────

export async function getBroadcastsForIncident(
  incidentId: string,
): Promise<BroadcastMessage[]> {
  const q = query(
    collection(db, COLLECTIONS.BROADCASTS),
    where('incidentId', '==', incidentId),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id:            d.id,
      incidentId:    data.incidentId,
      propertyId:    data.propertyId,
      scope:         data.scope as BroadcastScope,
      targetFloorId: data.targetFloorId ?? undefined,
      targetZone:    data.targetZone ?? undefined,
      messageEn:     data.messageEn,
      messageHi:     data.messageHi ?? undefined,
      sentBy:        data.sentBy,
      sentAt:        data.sentAt?.toDate?.() ?? new Date(),
    } satisfies BroadcastMessage;
  });
}
