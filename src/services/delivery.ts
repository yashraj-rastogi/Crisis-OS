export type Delivery = 'queued' | 'confirmed' | 'unknown';

export function deliveryState(exists: boolean, cached: boolean, pending: boolean, queued: boolean): Delivery {
  if (queued) return 'queued';
  return exists && !cached && !pending ? 'confirmed' : 'unknown';
}

export const deliveryLabel: Record<Delivery, string> = {
  queued: 'Saved on this device. Delivery pending.',
  unknown: 'Delivery unconfirmed',
  confirmed: 'Status recorded by the server',
};
