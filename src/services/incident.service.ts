import { summarizeRoster } from './roster';
import {
  collection, doc, setDoc, getDoc, getDocsFromServer, getDocFromServer, updateDoc, getDocs,
  query, where, orderBy, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { db } from '@/services/firebase';
import { COLLECTIONS } from '@/lib/constants';
import type { IncidentType, IncidentState, AIStructuredOutput, Role, HandoffSummary, GuestResponse, TimelineEvent } from '@/lib/types';
import { addTimelineEvent } from '@/services/timeline.service';
import { publishTransition } from '@/services/broadcast.service';

// ---- Types -------------------------------------------------

export interface IncidentLocation {
  floorId?: string;
  floorLabel?: string;
  zone?: string;
  freeText: string;
}

export interface CreateIncidentData {
  propertyId: string;
  orgId: string;
  type: IncidentType;
  location: IncidentLocation;
  details: string;
  createdBy: string;
  createdByRole: Role;
}

export interface IncidentDoc {
  draftMessage?: { en: string; hi: string };
  draftRevision?: number;
  id: string;
  propertyId: string;
  orgId: string;
  type: IncidentType;
  location: IncidentLocation;
  details: string;
  state: IncidentState;
  aiOutput?: AIStructuredOutput;
  createdBy: string;
  createdByRole: Role;
  createdAt: Date;
  resolvedAt?: Date;
}

// ---- Service -----------------------------------------------

export async function createIncident(data: CreateIncidentData): Promise<string> {
  const ref = doc(collection(db, COLLECTIONS.INCIDENTS));
  await setDoc(ref, {
    ...data,
    state: 'draft' as IncidentState,
    createdAt: serverTimestamp(),
  });

  // Emit timeline event
  await addTimelineEvent({
    incidentId: ref.id,
    type: 'incident_created',
    actorUid: data.createdBy,
    actorRole: data.createdByRole,
    message: `Incident reported: ${data.type} at ${data.location.freeText}`,
  });

  return ref.id;
}

export async function getIncident(id: string): Promise<IncidentDoc | null> {
  const snap = await getDoc(doc(db, COLLECTIONS.INCIDENTS, id));
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    id: snap.id,
    propertyId: d.propertyId,
    orgId: d.orgId,
    type: d.type,
    location: d.location,
    details: d.details,
    state: d.state,
    aiOutput: d.aiOutput,
    createdBy: d.createdBy,
    createdByRole: d.createdByRole,
    createdAt: (d.createdAt as Timestamp)?.toDate?.() ?? new Date(),
    draftMessage: d.draftMessage, draftRevision: d.draftRevision,
    resolvedAt: d.resolvedAt ? (d.resolvedAt as Timestamp).toDate() : undefined,
  };
}

export async function listIncidentsByProperty(propertyId: string): Promise<IncidentDoc[]> {
  const q = query(
    collection(db, COLLECTIONS.INCIDENTS),
    where('propertyId', '==', propertyId),
    orderBy('createdAt', 'desc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map((s) => {
    const d = s.data();
    return {
      id: s.id,
      propertyId: d.propertyId,
      orgId: d.orgId,
      type: d.type,
      location: d.location,
      details: d.details,
      state: d.state,
      aiOutput: d.aiOutput,
      createdBy: d.createdBy,
      createdByRole: d.createdByRole,
      createdAt: (d.createdAt as Timestamp)?.toDate?.() ?? new Date(),
      draftMessage: d.draftMessage, draftRevision: d.draftRevision,
    resolvedAt: d.resolvedAt ? (d.resolvedAt as Timestamp).toDate() : undefined,
    };
  });
}

export async function listActiveIncidentsByProperty(propertyId: string) {
  const q = query(
    collection(db, COLLECTIONS.INCIDENTS),
    where('propertyId', '==', propertyId),
    where('state', '==', 'active'),
  );
  const snap = await getDocs(q);
  return snap.docs.map((s) => ({ id: s.id, ...s.data() }));
}

export async function resolveIncident(
  incidentId: string,
  propertyId: string,
  userId: string,
  userRole: Role,
  closure: { reason: string; outstanding: string[]; version: number },
) {
  await publishTransition({ closure,
    incidentId, propertyId, scope: 'all',
    messageEn: 'Management marked this incident resolved.',
    messageHi: 'प्रबंधन ने इस घटना को समाप्त घोषित किया है।',
    sentBy: userId, sentByRole: userRole,
  }, 'resolved');
}

export async function updateIncidentAIOutput(
  incidentId: string,
  aiOutput: AIStructuredOutput,
) {
  await updateDoc(doc(db, COLLECTIONS.INCIDENTS, incidentId), { aiOutput });
}

export async function generateHandoffSummary(
  incidentId: string,
  managerUid: string
): Promise<string> {
  const inc = await getIncident(incidentId);
  if (!inc) throw new Error('Incident not found.');

  const qResponses = query(
    collection(db, COLLECTIONS.GUEST_RESPONSES),
    where('incidentId', '==', incidentId)
  );
  const [snapResponses, roster] = await Promise.all([
    getDocsFromServer(qResponses),
    getDocsFromServer(query(collection(db, COLLECTIONS.USERS),
      where('propertyId', '==', inc.propertyId), where('role', '==', 'guest'))),
  ]);
  const responses = snapResponses.docs.map(d => d.data() as GuestResponse);

  const counts = summarizeRoster(roster.docs.map(d => d.id), responses);
  const unresolvedCritical = responses.filter(r => r.status === 'need_help' || r.status === 'unable_to_move');
  
  const affectedZonesSet = new Set<string>();
  responses.forEach(r => { if (r.zone) affectedZonesSet.add(r.zone); });
  const affectedZones = Array.from(affectedZonesSet);

  const qTimeline = query(
    collection(db, COLLECTIONS.TIMELINE),
    where('incidentId', '==', incidentId),
  );
  const snapTimeline = await getDocsFromServer(qTimeline);
  const timeline = snapTimeline.docs.map(d => {
    const data = d.data();
    return {
      ...data,
      timestamp: data.timestamp?.toDate?.() ?? new Date()
    };
  }) as TimelineEvent[];
  // Sort client-side to avoid requiring a composite index
  timeline.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  const responderLink = `${window.location.origin}/responder/incidents/${incidentId}/view`;

  const summary: HandoffSummary = {
    id: incidentId,
    incidentId,
    propertyId: inc.propertyId,
    summary: (await getDocFromServer(doc(db, 'guestAlerts', incidentId))).data()?.messageEn || 'No published message',
    severity: inc.aiOutput?.severity || 'medium',
    affectedZones,
    unresolvedCritical,
    timeline,
    totalGuests: counts.total,
    registeredGuests: counts.registered,
    safeCount: counts.safe,
    helpCount: counts.needHelp,
    unableCount: counts.unableToMove,
    pendingCount: counts.pending,
    generatedAt: new Date(),
    generatedBy: managerUid,
    responderLink,
  };

  // Serialize nested objects for Firestore (Dates → ISO strings)
  const serializableUnresolved = unresolvedCritical.map(r => ({
    ...r,
    respondedAt: r.respondedAt instanceof Date ? r.respondedAt.toISOString() : r.respondedAt,
    updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : r.updatedAt,
  }));
  const serializableTimeline = timeline.map(t => ({
    ...t,
    timestamp: t.timestamp instanceof Date ? t.timestamp.toISOString() : t.timestamp,
  }));

  await setDoc(doc(db, COLLECTIONS.HANDOFFS, incidentId), {
    ...summary,
    unresolvedCritical: serializableUnresolved,
    timeline: serializableTimeline,
    generatedAt: serverTimestamp(),
  });

  await addTimelineEvent({
    incidentId,
    type: 'handoff_generated',
    actorUid: managerUid,
    actorRole: 'manager',
    message: 'Responder handoff summary generated',
  });

  return responderLink;
}

/** Parse a value that may be a Firestore Timestamp, ISO string, or Date */
function toDate(v: any): Date {
  if (!v) return new Date();
  if (typeof v.toDate === 'function') return v.toDate();   // Firestore Timestamp
  if (typeof v === 'string') return new Date(v);            // ISO string
  if (v instanceof Date) return v;
  return new Date();
}

export async function getHandoffSummary(incidentId: string): Promise<HandoffSummary | null> {
  const snap = await getDocFromServer(doc(db, COLLECTIONS.HANDOFFS, incidentId));
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    ...data,
    generatedAt: toDate(data.generatedAt),
    timeline: data.timeline?.map((t: any) => ({ ...t, timestamp: toDate(t.timestamp) })) || [],
    unresolvedCritical: data.unresolvedCritical?.map((r: any) => ({
      ...r,
      respondedAt: toDate(r.respondedAt),
      updatedAt: toDate(r.updatedAt),
    })) || []
  } as HandoffSummary;
}
