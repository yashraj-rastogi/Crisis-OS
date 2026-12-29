import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { getFirestore } from 'firebase-admin/firestore';

const key = defineSecret('GEMINI_API_KEY');

function buildPrompt(
  type: string,
  location: string,
  details: string,
): string {
  return `You are an expert crisis response coordinator for a hospitality property (hotel/hostel).
A ${type.replace('_', ' ')} emergency has been reported.

Location: ${location}
Staff report: "${details}"

Respond ONLY with a valid JSON object (no markdown, no explanation) matching this exact schema:
{
  "summary": "<2-3 sentence factual situation summary for internal use>",
  "severity": "<one of: low | medium | high | critical>",
  "guestInstructions": {
    "en": "<calm, clear 1-2 sentence instruction for guests in English, max 60 words>",
    "hi": "<same instruction translated to Hindi>",
    "es": "<same instruction translated to Spanish>",
    "fr": "<same instruction translated to French>"
  },
  "staffChecklist": [
    "<immediate action 1>",
    "<immediate action 2>",
    "<immediate action 3>",
    "<immediate action 4>",
    "<immediate action 5>"
  ],
  "escalationRecommendation": "<one sentence on whether/how to escalate to external services>",
  "doNotList": [
    "<thing guests/staff must NOT do 1>",
    "<thing guests/staff must NOT do 2>",
    "<thing guests/staff must NOT do 3>"
  ]
}`;
}


export const incidentAssistant = onCall({
  region: 'asia-south1', secrets: [key], maxInstances: 2, timeoutSeconds: 25,
}, async request => {
  if (!request.auth || request.auth.token.firebase.sign_in_provider === 'anonymous') {
    throw new HttpsError('unauthenticated', 'Team account required.');
  }
  const { incidentId, mode, stats } = request.data ?? {};
  if (typeof incidentId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(incidentId)
    || !['draft', 'summary'].includes(mode)) {
    throw new HttpsError('invalid-argument', 'Invalid request.');
  }
  const uid = request.auth.uid;
  const db = getFirestore();
  const prompt = await db.runTransaction(async tx => {
    const [profile, incident] = await tx.getAll(db.doc('users/' + uid), db.doc('incidents/' + incidentId));
    const user = profile.data(), report = incident.data();
    const allowed = user && report && user.propertyId && user.propertyId === report.propertyId
      && ['manager','org_admin','staff'].includes(user.role)
      && (mode === 'summary' ? report.state === 'active' && user.role !== 'staff'
        : report.state === 'draft' && (user.role !== 'staff' || report.createdBy === uid));
    if (!allowed) throw new HttpsError('permission-denied', 'Incident unavailable.');
    const property = await tx.get(db.collection('properties').doc(user.propertyId));
    if (!property.get('isActive') || property.get('orgId') !== user.orgId) {
      throw new HttpsError('permission-denied', 'Property unavailable.');
    }
    const limit = db.collection('assistantLimits').doc(uid);
    const last = (await tx.get(limit)).get('last') ?? 0;
    if (Date.now() - last < 10000) throw new HttpsError('resource-exhausted', 'Try again later.');
    tx.set(limit, { last: Date.now() });
    if (mode === 'draft') {
      return buildPrompt(String(report.type).slice(0,60), String(report.location?.freeText).slice(0,200),
        String(report.details).slice(0,3000));
    }
    const counts: Record<string, number> = {};
    for (const field of ['safe','needHelp','unableToMove','pending','total']) {
      const n = stats?.[field];
      if (!Number.isSafeInteger(n) || n < 0) throw new HttpsError('invalid-argument', 'Invalid counts.');
      counts[field] = n;
    }
    return 'Summarize these drill check-ins in two factual sentences for manager review. ' +
      'Pending refers to registered profiles without a response. Do not infer occupancy or dispatch. ' +
      JSON.stringify(counts);
  });
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key.value() },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: mode === 'draft' ? 'application/json' : 'text/plain' } }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new HttpsError('unavailable', 'Draft unavailable.');
  const result = await response.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = result.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new HttpsError('unavailable', 'No draft returned.');
  return text;
});
