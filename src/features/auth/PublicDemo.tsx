import { useState } from 'react';
import { ArrowRight, Building2, ClipboardCheck, Radio, ShieldCheck, User } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export const demoPassword = 'TryCrisis42';
const roles = [
  ['Manager', Radio, 'Review requests and coordinate the response'],
  ['Guest', User, 'Check in from room 204'],
  ['Staff', ClipboardCheck, 'Complete a floor checklist'],
  ['Responder', ShieldCheck, 'Review the handoff and report progress'],
  ['Admin', Building2, 'Manage the hotel and start a new drill'],
] as const;

export type DemoRole = typeof roles[number][0];
const address = (role: DemoRole) => role.toLowerCase() + '@crisis.example';

export function demoLogin(email: string) {
  return roles.find(([role]) => address(role) === email.trim().toLowerCase())?.[0];
}

export function DemoAccounts({ enter }: { enter: (role: DemoRole) => void }) {
  return (
    <section className="glass-card p-5 sm:p-7">
      <h2 className="text-lg font-semibold text-white">Try a demo account</h2>
      <p className="text-sm text-slate-300 mt-1">Choose a role to start instantly, or sign in with the email below and the shared demo password.</p>
      <p className="my-4 rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-300">
        Password <code className="ml-2 font-bold text-cyan-300">{demoPassword}</code>
      </p>
      <div className="space-y-2">
        {roles.map(([role, Icon]) => (
          <button key={role} onClick={() => enter(role)}
            className="flex w-full items-center gap-3 rounded-xl border border-slate-700 p-3 text-left hover:border-cyan-400 hover:bg-slate-800">
            <Icon className="w-5 h-5 text-cyan-300 shrink-0" />
            <span className="flex-1 min-w-0">
              <strong className="text-sm text-white">{role}</strong>
              <span className="block text-xs text-slate-300 break-all">{address(role)}</span>
            </span>
            <ArrowRight className="w-4 h-4 text-slate-400" />
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-400 mt-4">Fictional hotel · Only in this tab · No real alerts</p>
    </section>
  );
}

const tasks = ['Review the guest list', 'Check room assignments', 'Report floor status'];
const reports = ["I'm Safe", 'I Need Help', "I Can't Move"] as const;

// This simulation never establishes a Firebase session or calls live services.
export function PublicDemo({ initialRole, exit }: { initialRole: DemoRole; exit: () => void }) {
  const [role, setRole] = useState(initialRole);
  const [hotel, setHotel] = useState('Orchid House');
  const [message, setMessage] = useState('Power outage drill on floor 2. Please check in with your current status.');
  const [draft, setDraft] = useState(message);
  const [report, setReport] = useState<string>(reports[1]);
  const [done, setDone] = useState<string[]>([]);
  const [ack, setAck] = useState(false);
  const [handoff, setHandoff] = useState(true);
  const [attended, setAttended] = useState(false);
  const [closed, setClosed] = useState(false);
  const [events, setEvents] = useState(['Room 204 requested help', 'Manager shared the drill with responders']);
  const log = (event: string) => setEvents(old => [event, ...old].slice(0, 6));
  const needsHelp = report !== reports[0];
  const input = 'mt-2 block w-full bg-slate-950 border border-slate-600 p-3 rounded-lg text-white';

  return (
    <main className="max-w-3xl mx-auto p-4 sm:p-8 space-y-5 text-slate-200">
      <header className="flex items-center justify-between gap-3">
        <strong className="text-cyan-300">Crisis OS · Demo</strong>
        <Button variant="outline" size="sm" onClick={exit}>Exit demo</Button>
      </header>
      <p className="text-sm text-slate-300">Switch roles to follow the same drill. Nothing is sent. Refresh or exit to reset.</p>
      <nav aria-label="Switch demo role" className="flex flex-wrap gap-2">
        {roles.map(([name]) => <Button size="sm" key={name} aria-pressed={role === name}
          variant={role === name ? 'primary' : 'outline'} onClick={() => setRole(name)}>{name}</Button>)}
      </nav>
      <section className="glass-card p-5 sm:p-7 space-y-4 break-words">
        <p className="text-sm text-cyan-300">{hotel} · Floor 2 · {closed ? 'Resolved' : 'Active drill'}</p>
        <h1 className="font-bold text-2xl text-white">{role} dashboard</h1>
        <p className="text-sm text-slate-300">{roles.find(([name]) => name === role)?.[2]}</p>
        {closed ? <p role="status">Drill closed. Switch to Admin to start another.</p> : <>
          <p className="rounded-lg bg-slate-800 p-4">{message}</p>
          {(role === 'Guest' || role === 'Manager' || (role === 'Responder' && handoff)) &&
            <p role="status">Room 204 · {report} {ack && '· Acknowledged'} {attended && '· Responder checked in'}</p>}
          {role === 'Guest' && <div className="grid gap-2">
            {reports.map(status => <Button key={status} variant={status === report ? 'primary' : 'outline'}
              aria-pressed={status === report} disabled={status === report} onClick={() => {
                setReport(status);
                setAck(false);
                setAttended(false);
                log('Room 204 · ' + status);
              }}>{status}</Button>)}
          </div>}
          {role === 'Staff' && tasks.map(task => (
            <label key={task} className="flex items-center gap-3 p-3 rounded-lg bg-slate-800">
              <input type="checkbox" className="w-5 h-5" checked={done.includes(task)} onChange={e => {
                setDone(e.target.checked ? [...done, task] : done.filter(t => t !== task));
                log((e.target.checked ? 'Completed · ' : 'Reopened · ') + task);
              }} />{task}
            </label>
          ))}
          {role === 'Responder' && (handoff ?
            <Button disabled={attended} onClick={() => { setAttended(true); log('Responder checked in'); }}>
              {attended ? 'Checked in' : 'Check in at room 204'}
            </Button> : <p>Waiting for the manager to share the handoff.</p>)}
          {role === 'Manager' && <>
            <p>Staff tasks completed · {done.length} of {tasks.length}</p>
            <label className="block">Guest message
              <textarea className={input} value={draft} maxLength={300} onChange={e => setDraft(e.target.value)} />
            </label>
            <div className="flex gap-2 flex-wrap">
              <Button disabled={!draft.trim() || draft.trim() === message} onClick={() => {
                setMessage(draft.trim()); log('Manager updated the guest message');
              }}>Publish demo update</Button>
              {needsHelp && <Button disabled={ack} onClick={() => {
                setAck(true); log('Manager acknowledged the request');
              }}>Acknowledge request</Button>}
              <Button variant="outline" onClick={() => {
                setHandoff(!handoff); log(handoff ? 'Handoff withdrawn' : 'Handoff shared');
              }}>{handoff ? 'Withdraw handoff' : 'Share handoff'}</Button>
              <Button variant="outline" disabled={needsHelp} onClick={() => setClosed(true)}>Resolve drill</Button>
            </div>
            {needsHelp && <p className="text-sm text-amber-300">Try Guest and select “I'm Safe” before resolving the drill.</p>}
          </>}
        </>}
        {role === 'Admin' && <>
          <label className="block">Demo property name
            <input className={input} maxLength={50} value={hotel} onChange={e => setHotel(e.target.value)} />
          </label>
          <Button onClick={() => {
            setClosed(false); setReport(reports[0]); setAck(false); setAttended(false);
            setDone([]); setHandoff(false); setEvents(['Admin started a new drill']);
            setMessage('New hotel drill. Please check in.'); setDraft('New hotel drill. Please check in.');
          }}>Start a new drill</Button>
        </>}
      </section>
      {!closed && (role === 'Manager' || role === 'Admin' || (role === 'Responder' && handoff)) &&
        <section className="glass-card p-5 space-y-2">
          <h2 className="font-semibold">Recent activity</h2>
          <ul aria-live="polite">{events.map((event, index) =>
            <li key={index} className="text-sm py-2 border-t border-slate-700">{event}</li>)}</ul>
        </section>}
    </main>
  );
}
