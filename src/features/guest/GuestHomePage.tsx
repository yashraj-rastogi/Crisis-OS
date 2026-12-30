import { LanguageSwitcher, useGuestLanguage } from '@/components/ui/LanguageSwitcher';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '@/services/firebase';
import { INCIDENT_TYPE_LABELS } from '@/lib/constants';
import { ShieldCheck, AlertTriangle, ArrowRight } from 'lucide-react';
import type { IncidentType, IncidentState } from '@/lib/types';

interface ActiveIncident {
  id: string;
  type: IncidentType;
  state: IncidentState;
  messageEn: string; messageHi?: string;
}

export default function GuestHomePage() {
  const { user, logout, refreshUser } = useAuth();
  const [lang, setLang] = useGuestLanguage();
  const hindi = lang === 'hi';
  const navigate = useNavigate();
  const [incidents, setIncidents] = useState<ActiveIncident[]>([]);
  const [verified, setVerified] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setVerified(false);
    setIncidents([]);
    if (!user?.propertyId) { setLoading(false); return; }
    const q = query(
      collection(db, 'guestAlerts'),
      where('propertyId', '==', user.propertyId),
      where('state', '==', 'active'),
    );
    const unsub = onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      setVerified(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites);
      setIncidents(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ActiveIncident)));
      setLoading(false);
    }, () => {
      setVerified(false);
      setLoading(false);
    });
    return unsub;
  }, [user?.propertyId]);

  if (user && !user.propertyId) {
    return (
      <div className="space-y-4">
        <h1 className="font-semibold">Waiting for a property assignment</h1>
        <p>Share your user ID with your property administrator, then refresh your access.</p>
        <code className="block break-all">{user.uid}</code>
        <Button onClick={async () => { await refreshUser(); navigate('/'); }}>Refresh access</Button>
        <button className="block" onClick={() => logout()}>Sign out</button>
      </div>
    );
  }

  const hasActive = incidents.length > 0;

  return (
    <div className="space-y-6">
      {/* Status banner */}
      {!verified && !loading && <p role="status">{hindi ? 'वर्तमान जानकारी उपलब्ध नहीं है। यह संदेश पुराना हो सकता है।' : 'Live property status unavailable. Displayed information may be outdated.'}</p>}
      {hasActive ? (
        <div className="p-4 rounded-2xl bg-red-900/20 border border-red-700/50 animate-pulse-slow">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-red-900/40 border border-red-700 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6 text-red-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-red-300">{hindi ? 'आपात स्थिति' : 'Active Emergency'}</h2>
              <p className="text-sm text-red-300">{hindi ? incidents.length + ' सक्रिय घटनाएँ' : incidents.length + ' active incident' + (incidents.length > 1 ? 's' : '') + ' at your property'}</p>
            </div>
          </div>
        </div>
      ) : verified ? (
        <div className="p-6 rounded-2xl bg-emerald-900/20 border border-emerald-700/50 text-center">
          <div className="w-14 h-14 rounded-2xl bg-emerald-900/40 border border-emerald-700 flex items-center justify-center mx-auto mb-3">
            <ShieldCheck className="w-7 h-7 text-emerald-400" />
          </div>
          <h2 className="text-lg font-bold text-emerald-300">{hindi ? 'कोई सक्रिय चेतावनी नहीं' : 'No active alerts'}</h2>
          <p className="text-sm text-emerald-300 mt-1">{hindi ? 'यहाँ कोई सक्रिय घटना दर्ज नहीं है।' : 'No active incidents are listed for this property.'}</p>
        </div>
      ) : null}

      <div className="flex justify-end"><LanguageSwitcher value={lang} onChange={setLang} /></div>
      {incidents.map((inc) => (
        <Card key={inc.id}>
          <CardContent>
            <button className="flex w-full text-left items-start justify-between break-words" onClick={() => navigate('/guest/incidents/' + inc.id + '/alert')}>
              <div className="min-w-0">
                <Badge variant="high" dot className="mb-2">
                  {INCIDENT_TYPE_LABELS[inc.type] || inc.type} · #{inc.id.slice(-6)}
                </Badge>
                <p className="text-sm text-slate-300 mt-1">{(hindi && inc.messageHi || inc.messageEn)?.slice(0, 120)}</p>
              </div>
              <ArrowRight className="w-5 h-5 text-slate-500 flex-shrink-0 mt-1" />
            </button>
            <div className="mt-3">
              <Button aria-label={(hindi ? 'स्थिति बताएँ' : 'Check In Now') + ' · ' + inc.type + ' · ' + inc.id.slice(-6)} size="sm" variant="danger" className="w-full" onClick={(e) => { e.stopPropagation(); navigate(`/guest/incidents/${inc.id}/check-in`); }}>
                {hindi ? 'स्थिति बताएँ' : 'Check In Now'}
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}

      {/* Loading */}
      {loading && (
        <div className="text-center py-8">
          <p className="text-sm text-slate-500">{hindi ? 'स्थिति जाँची जा रही है…' : 'Checking property status...'}</p>
        </div>
      )}
    </div>
  );
}
