import { summarizeRoster } from '@/services/roster';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getDocFromServer, getDocsFromServer, collection, query, where, doc, onSnapshot, Timestamp } from 'firebase/firestore';
import { useAuth } from '@/contexts/AuthContext';
import { resolveIncident } from '@/services/incident.service';
import { acknowledgeResponse, subscribeToResponseAggregates } from '@/services/guestResponse.service';
import { getSafetyAgentRecommendation } from '@/services/ai.service';
import type { IncidentDoc } from '@/services/incident.service';
import { db } from '@/services/firebase';
import type { GuestResponse } from '@/lib/types';
import { COLLECTIONS, GUEST_STATUS_LABELS, GUEST_STATUS_COLORS, INCIDENT_TYPE_LABELS } from '@/lib/constants';
import { Button } from '@/components/ui/Button';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { MapOverlay } from '@/components/crisis/MapOverlay';
import { formatTimeAgo } from '@/lib/utils';
import {
  ShieldCheck, AlertCircle, MoveRight, Clock, Users, Radio, ArrowRight, CheckCircle2, Bot, RefreshCw, Sparkles
} from 'lucide-react';
import toast from 'react-hot-toast';

interface KPICardProps {
  label: string;
  count: number;
  total: number;
  icon: React.ReactNode;
  colorClass: string;
  urgent?: boolean;
}

function KPICard({ label, count, total, icon, colorClass, urgent }: KPICardProps) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <div className={`glass-card p-4 border ${urgent && count > 0 ? 'border-red-700 bg-red-900/10 animate-pulse-slow' : 'border-slate-800'}`}>
      <div className={`flex items-center gap-2 mb-2 ${colorClass}`}>
        {icon}
        <span className="text-xs font-semibold uppercase tracking-wide">{label}</span>
      </div>
      <p className={`text-3xl font-bold ${colorClass}`}>{count}</p>
      <div className="mt-2">
        <div className="h-1 bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              colorClass.includes('green') ? 'bg-green-500' :
              colorClass.includes('amber') ? 'bg-amber-500' :
              colorClass.includes('red')   ? 'bg-red-500' : 'bg-slate-600'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="text-xs text-slate-500 mt-1">{pct}% of {total} {label === 'Pending' ? 'registrations' : 'responses'}</p>
      </div>
    </div>
  );
}

function SafetyAgentPanel({ incidentId, agg, state }: { incidentId: string, agg: any, state: string }) {
  const [recommendation, setRecommendation] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const aggRef = useRef(agg);

  useEffect(() => {
    aggRef.current = agg;
  }, [agg]);

  const fetchRecommendation = useCallback(async () => {
    if (state === 'resolved') return;
    setLoading(true);
    const rec = await getSafetyAgentRecommendation(incidentId, aggRef.current);
    setRecommendation(rec);
    setLoading(false);
  }, [incidentId, state]);

  useEffect(() => {
    fetchRecommendation();
    const interval = setInterval(fetchRecommendation, 30000); // refresh every 30s
    return () => clearInterval(interval);
  }, [fetchRecommendation]);

  if (state === 'resolved') return null;

  return (
    <div className="glass-card p-4 border border-indigo-900/50 bg-indigo-950/20 relative overflow-hidden">
      <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
        <Bot className="w-24 h-24" />
      </div>
      <div className="flex items-center justify-between mb-3 relative z-10">
        <div className="flex items-center gap-2 text-indigo-400">
          <Sparkles className="w-4 h-4" />
          <h3 className="text-xs font-bold uppercase tracking-wider">Check-in summary</h3>
        </div>
        <button 
          onClick={fetchRecommendation} 
          disabled={loading}
          className="text-slate-400 hover:text-white transition-colors disabled:opacity-50"
          title="Refresh Recommendation"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
        </button>
      </div>
      <div className="relative z-10 min-h-[40px]">
        {loading && !recommendation ? (
          <div className="flex items-center gap-2 text-sm text-slate-400 animate-pulse">
            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-bounce" style={{ animationDelay: '0ms' }} />
            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-bounce" style={{ animationDelay: '150ms' }} />
            <span className="w-2 h-2 rounded-full bg-indigo-500 animate-bounce" style={{ animationDelay: '300ms' }} />
            <span className="ml-2">Analyzing live conditions...</span>
          </div>
        ) : (
          <p className="text-sm text-slate-200 leading-relaxed font-medium">
            {recommendation || "Monitor the situation closely."}
          </p>
        )}
      </div>
    </div>
  );
}

export default function LiveResponseBoard() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const { user } = useAuth();

  const [incident, setIncident]     = useState<IncidentDoc | null>(null);
  const [responses, setResponses]   = useState<GuestResponse[]>([]);
  const [roster, setRoster] = useState<string[]>([]);
  const [rosterReady, setRosterReady] = useState(false);
  const [reportsReady, setReportsReady] = useState(false);
  const agg = summarizeRoster(roster, responses);
  const verified = rosterReady && reportsReady;
  const propertyId = incident?.propertyId;
  useEffect(() => {
    setRosterReady(false);
    setRoster([]);
    if (!propertyId) return;
    return onSnapshot(query(collection(db, COLLECTIONS.USERS),
      where('propertyId', '==', propertyId), where('role', '==', 'guest')),
    { includeMetadataChanges: true }, snap => {
      setRoster(snap.docs.map(row => row.id));
      setRosterReady(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites);
    }, () => setRosterReady(false));
  }, [propertyId]);
  const [fetching, setFetching]     = useState(true);
  const [resolving, setResolving]   = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError]           = useState('');

  const [reason, setReason] = useState('');
  const [review, setReview] = useState<{version: number; cases: GuestResponse[]}>();
  const beginReview = async () => {
    if (!id || resolving) return;
    setResolving(true);
    setReason('');
    setError('');
    try {
      const latest = await getDocFromServer(doc(db, COLLECTIONS.INCIDENTS, id));
      const reports = await getDocsFromServer(query(collection(db, COLLECTIONS.GUEST_RESPONSES), where('incidentId', '==', id)));
      const cases = reports.docs.map(row => ({ ...row.data(), id: row.id, updatedAt: row.data().updatedAt.toDate() } as GuestResponse)).filter(row => row.status !== 'safe');
      setReview({version: latest.data()?.reportVersion ?? 0, cases});
      setShowConfirm(true);
    } catch {
      setError('Cannot verify guest reports. Reconnect and try again.');
    } finally {
      setResolving(false);
    }
  };

  const handleResolve = async () => {
    if (!id || !incident || !user) return;
    setResolving(true);
    setError('');
    try {
      if (!review || !reason.trim()) throw Error('Review required.');
      await resolveIncident(id, incident.propertyId, user.uid, user.role, {
        reason: reason.trim(), version: review.version, outstanding: review.cases.map(row => row.id),
      });
      toast.success('Resolution published in the app.');
      navigate('/manager/dashboard');
    } catch (err) {
      setShowConfirm(false);
      setError(err instanceof Error && /changed/.test(err.message)
        ? err.message : 'Resolution unconfirmed. Reconnect and check the incident status.');
      setResolving(false);
    }
  };

  // Real-time subscription to incident state changes
  useEffect(() => {
    if (!id) return;
    const unsub = onSnapshot(doc(db, COLLECTIONS.INCIDENTS, id), (snap) => {
      if (!snap.exists()) {
        setError('Incident not found.');
        setFetching(false);
        return;
      }
      const d = snap.data();
      setIncident({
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
        resolvedAt: d.resolvedAt ? (d.resolvedAt as Timestamp).toDate() : undefined,
      });
      setFetching(false);
    }, (err) => {
      console.error('[LiveBoard] Incident snapshot error:', err);
      setError('Failed to load incident.');
      setFetching(false);
    });
    return unsub;
  }, [id]);

  // Realtime subscription to guest responses
  useEffect(() => {
    if (!id) return;
    setResponses([]);
    setReportsReady(false);
    const unsub = subscribeToResponseAggregates(id, (data) => {
      setReportsReady(data.verified);
      setResponses(data.responses);
    }, () => setReportsReady(false));
    return unsub;
  }, [id]);

  if (fetching) {
    return (
      <div className="page-container py-6 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[1,2,3,4].map(i => <div key={i} className="glass-card p-4 h-28 animate-pulse" />)}
        </div>
      </div>
    );
  }

  if (!incident) {
    return <div className="page-container py-6"><AlertBanner type="danger">{error || 'Incident not found.'}</AlertBanner></div>;
  }

  return (
    <div className="page-container py-6 space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            {incident.state === 'resolved' ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-green-400" />
                <span className="text-xs font-semibold text-green-400 uppercase tracking-wide">Resolved</span>
              </>
            ) : (
              <>
                <Radio className="w-4 h-4 text-red-400 animate-pulse" />
                <span className="text-xs font-semibold text-red-400 uppercase tracking-wide">{verified ? 'Live response' : 'Updates unverified'}</span>
              </>
            )}
          </div>
          <h1 className="text-2xl font-bold text-white">{INCIDENT_TYPE_LABELS[incident.type]}</h1>
          <p className="text-sm text-slate-400">{incident.location.freeText}</p>
        </div>
        <div className="flex items-center gap-2">
          {incident.state === 'active' && !showConfirm && (
            <Button
              size="sm"
              variant="outline"
              className="border-green-800 text-green-400 hover:bg-green-900/30 hover:text-green-300"
              loading={resolving}
              onClick={beginReview}
            >
              Resolve Incident
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate(`/manager/incidents/${id}/handoff`)}
            icon={<ArrowRight className="w-3.5 h-3.5" />}
          >
            Handoff
          </Button>
        </div>
      </div>

      {showConfirm && incident.state === 'active' && (
        <div className="glass-card p-5 border border-green-900/50 bg-green-900/10">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-green-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-white">Outstanding requests ({review?.cases.length})</p>
              {review?.cases.map(row => <p key={row.id}>{row.guestName} · {row.roomLabel} {row.note} · {row.status.replace(/_/g,' ')} · {row.acknowledgedBy ? 'Acknowledged' : 'Unacknowledged'} · {row.updatedAt.toLocaleString()}</p>)}
              <label>Resolution reason or transfer of care ({user?.displayName})
                <textarea maxLength={1000} className="block w-full bg-slate-900 text-white" value={reason} onChange={e => setReason(e.target.value)} />
              </label>
              <p className="text-xs text-slate-300 mt-1">This closes the incident and publishes a resolution notice in the app.</p>
              <div className="flex gap-3 mt-4">
                <Button size="sm" variant="outline" onClick={() => setShowConfirm(false)} disabled={resolving}>Cancel</Button>
                <Button size="sm" disabled={!reason.trim()} onClick={handleResolve} loading={resolving} className="bg-green-600 hover:bg-green-500 text-white border-green-500">Confirm resolution</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && <AlertBanner type="danger">{error}</AlertBanner>}
      {!verified && <p role="status">Waiting for server confirmation. Counts may be stale or incomplete.</p>}
      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KPICard label="Safe"         count={agg.safe}         total={agg.total} icon={<ShieldCheck className="w-4 h-4" />} colorClass="text-green-400" />
        <KPICard label="Need Help"    count={agg.needHelp}     total={agg.total} icon={<AlertCircle className="w-4 h-4" />} colorClass="text-amber-400" urgent />
        <KPICard label="Can't Move"   count={agg.unableToMove} total={agg.total} icon={<MoveRight className="w-4 h-4" />}   colorClass="text-red-400"   urgent />
        <KPICard label="Pending"      count={agg.pending}      total={agg.registered} icon={<Clock className="w-4 h-4" />}       colorClass="text-slate-400" />
      </div>

      {/* SafetyAgent AI Recommendation Panel */}
      {verified && <SafetyAgentPanel incidentId={incident.id} agg={agg} state={incident.state} />}

      {/* Spatial Awareness Map — Managers can place hazard pins */}
      {id && incident.propertyId && incident.state !== 'resolved' && (
        <MapOverlay
          incidentId={id}
          propertyId={incident.propertyId}
          targetFloorId={incident.location.floorId}
          editable
          userId={user?.uid}
        />
      )}

      {/* Total badge */}
      <div className="flex items-center gap-2 text-sm text-slate-400">
        <Users className="w-4 h-4" />
        Responses {agg.total} · Registered profiles {agg.registered} · Pending {agg.pending}
      </div>

      {/* Critical guests (need help or can't move) — always visible */}
      {(agg.needHelp > 0 || agg.unableToMove > 0) && (
        <div className="glass-card p-5 border border-red-900/50">
          <p className="text-xs font-semibold text-red-400 uppercase tracking-wide mb-3">
            ⚠ Guests Requiring Immediate Attention
          </p>
          <div className="space-y-2">
            {responses
              .filter((r) => r.status === 'need_help' || r.status === 'unable_to_move')
              .map((r) => (
                <div key={r.id} className="flex items-center justify-between bg-slate-800/60 rounded-lg px-3 py-2">
                  <div>
                    <p className="text-sm font-medium text-white">{r.guestName}</p>
                    <p className="text-xs text-slate-400">Room {r.roomLabel} · {r.note || (r.floorLabel === 'Unknown' ? 'Location unconfirmed' : 'Floor ' + r.floorLabel)}</p>
                    {verified && r.acknowledgedBy ? <p className="text-xs text-green-300">Acknowledged</p>
                      : incident.state === 'active' && user && (
                        <Button size="sm" disabled={!verified} onClick={async () => {
                          try {
                            await acknowledgeResponse(r, user.uid);
                          } catch {
                            toast.error('Acknowledgement unavailable. Check the latest report.');
                          }
                        }}>Acknowledge request</Button>
                      )}
                  </div>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${GUEST_STATUS_COLORS[r.status]}`}>
                    {GUEST_STATUS_LABELS[r.status]}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Full Response Table */}
      {responses.length > 0 && (
        <div className="glass-card overflow-hidden">
          <div className="p-4 border-b border-slate-800">
            <p className="text-sm font-semibold text-slate-300">All Responses</p>
          </div>
          <div className="divide-y divide-slate-800">
            {responses.map((r) => (
              <div key={r.id} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-800/30 transition-colors">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-white truncate">{r.guestName}</p>
                  <p className="text-xs text-slate-400">Room {r.roomLabel} · {r.note || (r.floorLabel === 'Unknown' ? 'Location unconfirmed' : 'Floor ' + r.floorLabel)}</p>
                </div>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${GUEST_STATUS_COLORS[r.status]}`}>
                  {GUEST_STATUS_LABELS[r.status]}
                </span>
                <span className="text-xs text-slate-500 hidden sm:block whitespace-nowrap">
                  {formatTimeAgo(r.updatedAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {responses.length === 0 && (
        <div className="glass-card p-10 text-center">
          <Clock className="w-8 h-8 text-slate-600 mx-auto mb-3" />
          <p className="text-slate-400 font-medium">Waiting for guest responses…</p>
          <p className="text-xs text-slate-500 mt-1">Recorded check-ins will appear here.</p>
        </div>
      )}
    </div>
  );
}
