import { deliveryLabel } from '@/services/delivery';
import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/services/firebase';
import { submitGuestResponse } from '@/services/guestResponse.service';
import { useAuth } from '@/contexts/AuthContext';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { LanguageSwitcher, useGuestLanguage } from '@/components/ui/LanguageSwitcher';
import { MapOverlay } from '@/components/crisis/MapOverlay';
import {
  ShieldCheck, AlertCircle, MoveHorizontal, Loader2, Siren,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface StatusOption {
  status: 'safe' | 'need_help' | 'unable_to_move';
  label: string;
  sublabel: string;
  icon: React.ReactNode;
  color: string;
  border: string;
}

const STATUS_OPTIONS: StatusOption[] = [
  {
    status:   'safe',
    label:    "I'm Safe",
    sublabel: 'I can move and am not in danger',
    icon:     <ShieldCheck className="w-8 h-8" />,
    color:    'text-green-400',
    border:   'border-green-700 hover:border-green-500',
  },
  {
    status:   'need_help',
    label:    'I Need Help',
    sublabel: 'I need assistance but can communicate',
    icon:     <AlertCircle className="w-8 h-8" />,
    color:    'text-amber-400',
    border:   'border-amber-700 hover:border-amber-500',
  },
  {
    status:   'unable_to_move',
    label:    "I Can't Move",
    sublabel: 'I am injured or trapped',
    icon:     <MoveHorizontal className="w-8 h-8" />,
    color:    'text-red-400',
    border:   'border-red-700 hover:border-red-500',
  },
];

export default function AlertDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, firebaseUser } = useAuth();
  const navigate = useNavigate();
  const [lang, setLang] = useGuestLanguage();

  const [submitting, setSubmitting] = useState<string | null>(null);
  const [error, setError]           = useState('');

  const [alert, setAlert] = useState<{ propertyId: string; floorId?: string; state: string; messageEn: string; messageHi?: string } | null>(null);
  const [verified, setVerified] = useState(false);
  useEffect(() => {
    if (!id) return;
    setAlert(null);
    setVerified(false);
    const stop = onSnapshot(doc(db, 'guestAlerts', id), { includeMetadataChanges: true }, snap => {
      setAlert(snap.exists() ? snap.data() as NonNullable<typeof alert> : null);
      setVerified(snap.exists() && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites);
    }, () => setVerified(false));
    return stop;
  }, [id]);

  const handleStatus = async (status: StatusOption['status']) => {
    if (!id || !firebaseUser) return;
    setError('');
    setSubmitting(status);
    try {
      const result = await submitGuestResponse({
        incidentId:  id,
        propertyId:  user?.propertyId ?? '',
        guestUid:    firebaseUser.uid,
        guestName:   firebaseUser.displayName ?? user?.displayName ?? 'Guest',
        roomLabel:   user?.roomId ?? 'Unknown',
        floorLabel:  'Unknown',
        status,
      });
      toast(deliveryLabel[result]);
      navigate(`/guest/incidents/${id}/check-in`);
    } catch {
      setError('Failed to submit status. Please try again.');
    } finally {
      setSubmitting(null);
    }
  };

  const message = lang === 'hi' && alert?.messageHi ? alert.messageHi : alert?.messageEn;
  if (!alert || alert.state === 'resolved') {
    return <p role="status">{verified ? message : 'Current alert unavailable. Check with property staff.'}</p>;
  }

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-8 flex flex-col max-w-lg mx-auto">
      {/* Language switcher */}
      <div className="flex justify-end mb-4">
        <LanguageSwitcher value={lang} onChange={setLang} />
      </div>
      <div className="glass-card p-5 mb-6 border-2 border-red-700 bg-red-950/20">
        <div className="flex items-center gap-3 mb-3">
          <Siren className="w-5 h-5 text-red-400" />
          <span className="text-xs font-bold uppercase tracking-widest text-red-300">Property alert</span>
        </div>
        <p className="text-white font-bold text-lg leading-snug mb-3">{message}</p>
        {!verified && <p role="status">Cached alert. Current status unverified.</p>}
      </div>

      {/* Map Overlay — spatial awareness */}
      {id && alert.propertyId && (
        <div className="mb-6">
          <MapOverlay
            incidentId={id}
            propertyId={alert.propertyId}
            targetFloorId={alert.floorId ?? undefined}
            compact
          />
        </div>
      )}

      {error && <div className="mb-4"><AlertBanner type="danger" dismissible>{error}</AlertBanner></div>}

      {/* Status selection */}
      <p className="text-sm font-semibold text-slate-300 mb-4 text-center uppercase tracking-wide">
        What is your current status?
      </p>

      <div className="space-y-3 flex-1">
        {STATUS_OPTIONS.map((opt) => (
          <button
            key={opt.status}
            onClick={() => handleStatus(opt.status)}
            disabled={!!submitting}
            className={`w-full flex items-center gap-4 p-5 rounded-2xl border-2 bg-slate-900/70 backdrop-blur-sm
              transition-all duration-200 active:scale-95 text-left
              ${submitting === opt.status ? 'opacity-100 scale-95' : 'hover:scale-102'}
              ${opt.border}`}
          >
            <span className={opt.color}>
              {submitting === opt.status
                ? <Loader2 className="w-8 h-8 animate-spin" />
                : opt.icon
              }
            </span>
            <div>
              <p className={`text-lg font-bold ${opt.color}`}>{opt.label}</p>
              <p className="text-xs text-slate-400 mt-0.5">{opt.sublabel}</p>
            </div>
          </button>
        ))}
      </div>

    </div>
  );
}
