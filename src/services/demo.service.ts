import { initializeApp, deleteApp } from 'firebase/app';
import { initializeAuth, connectAuthEmulator, signInAnonymously, inMemoryPersistence } from 'firebase/auth';
import { collection, doc, writeBatch, getFirestore, connectFirestoreEmulator, getDocFromServer, setDoc, terminate } from 'firebase/firestore';
import { commitResponse } from './guestResponse.service';
import { db } from './firebase';
import { COLLECTIONS } from '@/lib/constants';
import { generateJoinCode } from '@/lib/utils';
import type { Role, Property, Floor, Room } from '@/lib/types';

/**
 * Seeds a dummy property with floors and rooms for demonstration purposes.
 * @param orgId The organization ID to attach the property to
 * @returns { propertyId, joinCode }
 */
export async function seedDemoProperty(orgId: string) {
  const batch = writeBatch(db);

  // 1. Create Property
  const propRef = doc(collection(db, COLLECTIONS.PROPERTIES));
  const joinCode = generateJoinCode();
  
  const property: Property = {
    id: propRef.id,
    orgId,
    name: 'Grand Hotel Demo',
    type: 'hotel',
    address: '123 Demo Street',
    defaultLanguage: 'en',
    joinCode,
    isActive: true,
    createdAt: new Date(),
  };
  batch.set(propRef, property);
  batch.set(doc(db, COLLECTIONS.GUEST_ACCESS, joinCode), { propertyId: propRef.id, orgId });

  // 2. Create Floors
  const floorsData = [
    { label: 'Ground Floor', order: 0 },
    { label: 'Floor 1', order: 1 },
    { label: 'Floor 2', order: 2 },
  ];

  const floorDocs = floorsData.map((f) => {
    const ref = doc(collection(db, COLLECTIONS.FLOORS));
    const floor: Floor = {
      id: ref.id,
      propertyId: propRef.id,
      label: f.label,
      order: f.order,
    };
    batch.set(ref, floor);
    return floor;
  });

  // 3. Create Rooms
  const roomsData = [
    { floorIndex: 0, label: 'Lobby', zone: 'North Wing', type: 'common_area' },
    { floorIndex: 0, label: 'Restaurant', zone: 'South Wing', type: 'common_area' },
    { floorIndex: 1, label: '101', zone: 'North Wing', type: 'room' },
    { floorIndex: 1, label: '102', zone: 'North Wing', type: 'room' },
    { floorIndex: 1, label: '103', zone: 'South Wing', type: 'room' },
    { floorIndex: 2, label: '201', zone: 'North Wing', type: 'suite' },
    { floorIndex: 2, label: '202', zone: 'South Wing', type: 'suite' },
    { floorIndex: 2, label: 'Kitchen', zone: 'East Wing', type: 'common_area' },
  ];

  roomsData.forEach((r) => {
    const ref = doc(collection(db, COLLECTIONS.ROOMS));
    const room: Room = {
      id: ref.id,
      propertyId: propRef.id,
      floorId: floorDocs[r.floorIndex].id,
      label: r.label,
      zone: r.zone,
      type: r.type as 'room' | 'suite' | 'common_area' | 'bed',
    };
    batch.set(ref, room);
  });

  await batch.commit();
  console.log(`✅ Seeded Property: ${property.name} (Join Code: ${joinCode})`);

  return { propertyId: propRef.id, joinCode };
}

/**
 * Simulates dummy guest responses for an active incident to showcase the live dashboard.
 * @param incidentId 
 * @param propertyId 
 */
export async function simulateGuestResponses(incidentId: string, propertyId: string) {
  if (!drillEnabled) throw Error('Local emulator required');
  const property = (await getDocFromServer(doc(db, 'properties', propertyId))).data();
  const incident = (await getDocFromServer(doc(db, 'incidents', incidentId))).data();
  if (!property || incident?.propertyId !== propertyId || incident?.state !== 'active') throw Error('Active drill required');
  const dummyResponses = [
    { guestName: 'Alice Smith', roomLabel: '101', floorLabel: 'Floor 1', status: 'safe', note: '' },
    { guestName: 'Bob Johnson', roomLabel: '102', floorLabel: 'Floor 1', status: 'need_help', note: 'Smoke in hallway' },
    { guestName: 'Charlie Davis', roomLabel: '103', floorLabel: 'Floor 1', status: 'safe', note: '' },
    { guestName: 'Diana Prince', roomLabel: '201', floorLabel: 'Floor 2', status: 'unable_to_move', note: 'Twisted ankle' },
    { guestName: 'Evan Wright', roomLabel: '202', floorLabel: 'Floor 2', status: 'pending', note: '' },
  ] as const;

  // Give each simulated guest a separate, memory-only anonymous session.
  for (const row of dummyResponses) {
    const app = initializeApp(db.app.options, crypto.randomUUID());
    const guest = initializeAuth(app, { persistence: inMemoryPersistence });
    connectAuthEmulator(guest, 'http://127.0.0.1:9099', {disableWarnings:true});
    const client = getFirestore(app);
    connectFirestoreEmulator(client, '127.0.0.1', 8080);
    try {
      const { user } = await signInAnonymously(guest);
      await setDoc(doc(client, 'users', user.uid), {
        uid:user.uid, role:'guest', email:'', displayName:row.guestName, roomId:row.roomLabel,
        orgId:property.orgId, propertyId, joinCode:property.joinCode,
      });
      if (row.status !== 'pending') await commitResponse({ ...row, guestUid:user.uid, incidentId, propertyId }, client);
    } finally {
      await terminate(client);
      await deleteApp(app);
    }
  }
}

export const drillEnabled = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === 'true'
  && db.app.options.projectId === 'demo-crisis';

import { createIncident } from './incident.service';
import { structureIncident } from './ai.service';

/**
 * Simulates an IoT smoke detector triggering an incident automatically.
 */
export async function triggerMockSensorIncident(propertyId: string, orgId: string, actorUid: string, actorRole: Role) {
  if (!drillEnabled) throw Error('Local emulator required');
  const details = "AUTOMATED ALERT: Smoke detected by IoT Sensor #SD-402 in Main Kitchen. Rapid temperature rise detected.";
  
  const incidentId = await createIncident({
    propertyId,
    orgId,
    type: 'fire',
    location: { freeText: 'Main Kitchen' },
    details,
    createdBy: actorUid,
    createdByRole: actorRole,
  });

  // AI Structure in background
  structureIncident({
    incidentId,
    type: 'fire',
    location: 'Main Kitchen',
    details,
    actorUid,
    actorRole,
  }).catch(console.error);

  console.log(`✅ Triggered mock sensor incident ${incidentId}`);
  return incidentId;
}
