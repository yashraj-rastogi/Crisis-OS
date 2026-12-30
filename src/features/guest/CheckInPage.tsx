import { LanguageSwitcher, useGuestLanguage, hindiActions } from '@/components/ui/LanguageSwitcher';
import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/services/firebase';
import { COLLECTIONS, GUEST_STATUS_COLORS, GUEST_STATUS_LABELS } from '@/lib/constants';
import type { GuestResponse } from '@/lib/types';
import { deliveryLabel, deliveryState, type Delivery } from '@/services/delivery';
import { flushOfflineQueue, submitGuestResponse, queuedResponse } from '@/services/guestResponse.service';
import { useAuth } from '@/contexts/AuthContext';
import { ShieldCheck, AlertCircle, Clock, ChevronLeft } from 'lucide-react';
import { formatTimeAgo } from '@/lib/utils';
import toast from 'react-hot-toast';

export default function CheckInPage() {
  const { id } = useParams<{ id: string }>();
  const { user, firebaseUser } = useAuth();
  const navigate = useNavigate();

  const [response, setResponse]   = useState<Partial<GuestResponse> | null>(null);
  const [loading, setLoading]     = useState(true);
  const [updating, setUpdating]   = useState(false);

  const [lang, setLang] = useGuestLanguage();
  const hindi = lang === 'hi';
  const [note, setNote] = useState('');
  const [empty, setEmpty] = useState(false);
  const [alert, setAlert] = useState<{type:string; messageEn:string; messageHi?:string}>();
  const [resolved, setResolved] = useState(false);
  useEffect(() => {
    setAlert(undefined);
    setResolved(false);
    setNote('');
    if (!id) return;
    return onSnapshot(doc(db, 'guestAlerts', id), snap => {
      setAlert(snap.data() as typeof alert);
      setResolved(snap.data()?.state === 'resolved');
    }, () => setResolved(false));
  }, [id]);

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('crisis-response-sync', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('crisis-response-sync', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  const [delivery, setDelivery] = useState<Delivery>('unknown');

  useEffect(() => {
    if (!id || !firebaseUser) return;
    const uid = firebaseUser.uid;
    const readQueue = () => {
      const queued = queuedResponse(id, uid);
      if (queued) {
        setResponse({ status: queued.status, note: queued.note });
        setDelivery(queued.rejected ? 'rejected' : 'queued');
        setLoading(false);
      }
      return queued;
    };
    setEmpty(false); setResponse(null);
    setDelivery('unknown');
    readQueue();
    return onSnapshot(doc(db, COLLECTIONS.GUEST_RESPONSES, id + '_' + uid),
      { includeMetadataChanges: true },
      snap => {
        if (readQueue()) return;
        const data = snap.data();
        setEmpty(!data && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites);
        setDelivery(deliveryState(snap.exists(), snap.metadata.fromCache, snap.metadata.hasPendingWrites, false));
        setResponse(data ? { status: data.status, note: data.note, acknowledgedBy: data.acknowledgedBy, updatedAt: data.updatedAt?.toDate?.() } : null);
        setLoading(false);
      },
      () => {
        if (!readQueue()) setDelivery('unknown');
        setLoading(false);
      });
  }, [id, firebaseUser, revision]);

  const handleUpdateStatus = async (newStatus: 'safe' | 'need_help' | 'unable_to_move') => {
    if (!id || !firebaseUser) return;
    setUpdating(true);
    try {
      const result = await submitGuestResponse({
        incidentId:  id,
        propertyId:  user?.propertyId ?? '',
        guestUid:    firebaseUser.uid,
        guestName:   firebaseUser.displayName ?? user?.displayName ?? 'Guest',
        roomLabel:   user?.roomId ?? 'Unknown',
        floorLabel:  'Unknown',
        status: newStatus, note: note.trim() || response?.note || '',
      });
      setResponse({ status: newStatus, updatedAt: new Date(), note: note.trim() || response?.note });
      setDelivery(result);
    } catch {
      setDelivery('unknown');
      toast.error('Failed to update status.');
    } finally {
      setUpdating(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-primary-600 border-t-transparent rounded-full" />
      </div>
    );
  }

  const status = response?.status ?? 'pending';
  const Icon = delivery === 'confirmed' ? ShieldCheck : AlertCircle;
  const colorClass = GUEST_STATUS_COLORS[status] ?? 'text-slate-400';

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-10 flex flex-col items-center max-w-sm mx-auto">
      <button
        onClick={() => navigate(`/guest/incidents/${id}/alert`)}
        className="self-start min-h-[44px] flex items-center gap-1.5 text-sm text-slate-400 hover:text-white mb-8 transition-colors"
      >
        <ChevronLeft className="w-4 h-4" /> {hindi ? 'संदेश पर वापस जाएँ' : 'Back to Alert'}
      </button>

      {/* Status confirmation */}
      <div className="text-center mb-8">
        <div className={`w-20 h-20 rounded-full mx-auto flex items-center justify-center mb-4 border-2 ${colorClass.includes('green') ? 'bg-green-900/30 border-green-600' : colorClass.includes('amber') ? 'bg-amber-900/30 border-amber-600' : colorClass.includes('red') ? 'bg-red-900/30 border-red-600' : 'bg-slate-800 border-slate-700'}`}>
          <Icon className={`w-8 h-8 ${colorClass.split(' ')[0]}`} />
        </div>
        <LanguageSwitcher value={lang} onChange={setLang} />
        <p className="font-semibold break-words">{alert?.type?.replace(/_/g, ' ')} · #{id?.slice(-6)}</p>
        {hindi && alert && !alert.messageHi && <p>हिन्दी अनुवाद उपलब्ध नहीं है।</p>}
        <p className="mb-4 break-words">{hindi && alert?.messageHi || alert?.messageEn}</p>
        {delivery === 'queued' && <button onClick={() => void flushOfflineQueue().catch(() => toast.error('Retry failed'))}>{hindi ? 'फिर प्रयास करें' : 'Retry delivery'}</button>}
        <h1 className="text-2xl font-bold text-white mb-1" aria-live="polite">{empty && delivery === 'unknown' ? (hindi ? 'अभी जवाब नहीं दिया' : 'No check-in yet') : hindi ? {
          queued: 'इस डिवाइस पर सहेजा गया। भेजना बाकी है।', rejected: 'जवाब नहीं पहुँचा। स्टाफ से संपर्क करें।',
          unknown: 'पहुंच की पुष्टि नहीं हुई', confirmed: 'सर्वर पर दर्ज हो गया',
        }[delivery] : deliveryLabel[delivery]}</h1>
        <span className={`inline-block text-sm font-bold px-3 py-1 rounded-full border ${colorClass}`}>
          {hindi ? hindiActions[status] : GUEST_STATUS_LABELS[status]}
        </span>
        {response?.updatedAt && (
          <p className="text-xs text-slate-500 mt-3 flex items-center justify-center gap-1.5">
            <Clock className="w-3 h-3" />
            {hindi ? response.updatedAt.toLocaleString('hi-IN') : 'Updated ' + formatTimeAgo(response.updatedAt)}
          </p>
        )}
      </div>

      {/* Instructions */}
      <div className="glass-card p-5 w-full mb-6 text-center">
        <p className="text-sm text-slate-300">
          {delivery === 'confirmed' && response?.acknowledgedBy
            ? hindi ? 'मैनेजर ने अनुरोध देखा है। मदद भेजने की पुष्टि नहीं हुई है।' : 'A manager acknowledged your request. This does not confirm that help has been dispatched.'
            : hindi ? 'ऐप आपात सेवा को कॉल नहीं करता। मैनेजर की पुष्टि बाकी है।' : 'This app does not call emergency services. No manager acknowledgement confirmed.'}
        </p>
      </div>

      {resolved ? <p role="status">{hindi ? 'घटना समाप्त घोषित हुई। जवाब बंद हैं।' : 'Management marked this incident resolved. Check-ins are closed.'}</p> : <>
      <p className="text-xs text-slate-500 uppercase tracking-wide mb-3">{hindi ? 'स्थिति बदलें' : 'Update your status'}</p>
      <label>{hindi ? 'अभी कहाँ हैं? (वैकल्पिक)' : 'Current location (optional)'}
        <input placeholder={response?.note} className="block w-full p-3 bg-slate-900" value={note} maxLength={120} onChange={e => setNote(e.target.value)} />
      </label>
      <div className="w-full space-y-2">
        {[
          { status: 'safe' as const,           label: "I'm Safe",      color: 'border-green-700 text-green-400' },
          { status: 'need_help' as const,      label: 'I Need Help',   color: 'border-amber-700 text-amber-400' },
          { status: 'unable_to_move' as const, label: "I Can't Move",  color: 'border-red-700 text-red-400' },
        ].filter((opt) => delivery !== 'confirmed' || opt.status !== status).map((opt) => (
          <button
            key={opt.status}
            onClick={() => handleUpdateStatus(opt.status)}
            disabled={updating}
            className={`w-full py-3.5 rounded-xl border-2 text-sm font-semibold transition-all active:scale-95 ${opt.color} bg-slate-900/50 hover:bg-slate-800/50`}
          >
            {updating ? '…' : hindi ? hindiActions[opt.status] : opt.label}
          </button>
        ))}
      </div>
      </>}
    </div>
  );
}
