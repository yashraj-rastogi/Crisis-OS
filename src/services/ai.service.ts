// ============================================================
// Crisis OS — AI Service (BE-04)
// Calls Gemini to structure an incident report into a
// predictable AIStructuredOutput. Always normalizes output
// and falls back to AI_FALLBACK_TEMPLATES on failure.
// ============================================================

import { httpsCallable } from 'firebase/functions';
import {
  doc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db, functions } from '@/services/firebase';
import { COLLECTIONS, AI_FALLBACK_TEMPLATES } from '@/lib/constants';
import type { AIStructuredOutput, IncidentType, Role } from '@/lib/types';
import { addTimelineEvent } from '@/services/timeline.service';

async function assistant(incidentId: string, mode: 'draft' | 'summary', stats?: unknown) {
  if (import.meta.env.VITE_ENABLE_ASSISTANT !== 'true' || import.meta.env.VITE_USE_EMULATORS === 'true') {
    throw Error('Assistant disabled');
  }
  const call = httpsCallable<unknown, string>(functions, 'incidentAssistant', { timeout: 20000 });
  return (await call({ incidentId, mode, ...(stats ? { stats } : {}) })).data.trim();
}

// ── Normalizer ───────────────────────────────────────────────
function normalizeOutput(raw: unknown): AIStructuredOutput {
  const r = raw as Record<string, unknown>;

  const severity = ['low', 'medium', 'high', 'critical'].includes(
    r.severity as string,
  )
    ? (r.severity as AIStructuredOutput['severity'])
    : 'high';

  const rawInstructions = r.guestInstructions as Record<string, unknown> | undefined;

  const guestInstructions: AIStructuredOutput['guestInstructions'] = {
    en: typeof rawInstructions?.en === 'string' ? rawInstructions.en : 'Please remain calm and follow staff instructions.',
    hi: typeof rawInstructions?.hi === 'string' ? rawInstructions.hi : 'कृपया शांत रहें और कर्मचारियों के निर्देशों का पालन करें।',
    es: typeof rawInstructions?.es === 'string' ? rawInstructions.es : 'Por favor mantenga la calma y siga las instrucciones del personal.',
    fr: typeof rawInstructions?.fr === 'string' ? rawInstructions.fr : 'Veuillez rester calme et suivre les instructions du personnel.',
  };

  return {
    summary:                 typeof r.summary === 'string' ? r.summary : 'Emergency situation in progress. Please follow staff instructions.',
    severity,
    guestInstructions,
    staffChecklist:          Array.isArray(r.staffChecklist) ? r.staffChecklist.filter(item => typeof item === 'string') : ['Assess situation', 'Alert management', 'Assist guests as needed'],
    escalationRecommendation:typeof r.escalationRecommendation === 'string' ? r.escalationRecommendation : 'Contact relevant emergency services as appropriate.',
    doNotList:               Array.isArray(r.doNotList) ? r.doNotList.filter(item => typeof item === 'string') : [],
  };
}

// ── Fallback ─────────────────────────────────────────────────
function getFallback(type: IncidentType): AIStructuredOutput {
  const known = AI_FALLBACK_TEMPLATES[type as keyof typeof AI_FALLBACK_TEMPLATES];
  if (known) return known as AIStructuredOutput;

  return {
    summary:                 `A ${type.replace('_', ' ')} emergency has been reported. All occupants should follow staff instructions.`,
    severity:                'high',
    guestInstructions: {
      en: 'An emergency has been reported. Please remain calm, stay where you are, and follow all instructions from staff.',
      hi: 'एक आपात स्थिति की सूचना मिली है। कृपया शांत रहें और कर्मचारियों के निर्देशों का पालन करें।',
      es: 'Se ha reportado una emergencia. Por favor permanezca tranquilo y siga las instrucciones del personal.',
      fr: 'Une urgence a été signalée. Veuillez rester calme et suivre les instructions du personnel.',
    },
    staffChecklist: [
      'Alert management immediately',
      'Assess and secure the affected area',
      'Assist any guests requiring help',
      'Document the situation with photos if safe',
      'Stand by for manager instructions',
    ],
    escalationRecommendation: 'Contact relevant emergency services if situation warrants.',
    doNotList: ['Do not put yourself in danger', 'Do not spread unverified information'],
  };
}

// ── Main export ───────────────────────────────────────────────

export interface StructureIncidentParams {
  incidentId: string;
  type: IncidentType;
  location: string;   // human-readable e.g. "Floor 2 – Kitchen Area"
  details: string;
  actorUid: string;
  actorRole: Role;
}

/**
 * Calls Gemini to structure an incident report, stores the result
 * on the incident doc, and emits a timeline event.
 * Always resolves — never throws. Falls back on any failure.
 */
export async function structureIncident(
  params: StructureIncidentParams,
): Promise<AIStructuredOutput> {
  const { incidentId, type, actorUid, actorRole } = params;

  let output: AIStructuredOutput;

  let source = 'Model';
  try {
    const text = await assistant(incidentId, 'draft');
    // Strip possible markdown code fences
    const jsonText = text.startsWith('```')
      ? text.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '')
      : text;

    const parsed = JSON.parse(jsonText);
    output = normalizeOutput(parsed);
  } catch {
    source = 'Template';
    output = getFallback(type);
  }

  // Persist to Firestore
  try {
    const incidentRef = doc(db, COLLECTIONS.INCIDENTS, incidentId);
    await updateDoc(incidentRef, {
      aiOutput:       output,
      aiGeneratedAt:  serverTimestamp(),
    });

    await addTimelineEvent({
      incidentId,
      type: 'ai_generated',
      actorUid,
      actorRole,
      message: `${source} draft created (severity: ${output.severity})`,
    });
  } catch (storeErr) {
    console.error('[AI] Failed to persist AI output:', storeErr);
  }

  return output;
}

/**
 * Periodically called during an active incident to generate tactical recommendations
 * based on live aggregate guest stats.
 */
export async function getSafetyAgentRecommendation(
  incidentId: string,
  stats: { safe: number; needHelp: number; unableToMove: number; pending: number; total: number }
): Promise<string> {
  try {
    return await assistant(incidentId, 'summary', stats);
  } catch {
    return 'Automated summary unavailable. Review the recorded check-ins above.';
  }
}
