// Offline scorecard, wicket alerts and voice input.
import { useEffect, useState } from 'react';
import { api } from './api.js';

export function Scorecard({ online }) {
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stopped = false;
    const load = () => api('/matches/demo/scorecard')
      .then((d) => { if (!stopped) { setCard(d); setError(''); } })
      .catch((e) => { if (!stopped) setError(e.message); });
    load();
    const timer = setInterval(load, 6000);
    return () => { stopped = true; clearInterval(timer); };
  }, [online]);

  if (!card) return <p className="empty">{error || 'Loading the scorecard…'}</p>;
  if (!card.innings.length) return <p className="empty">The scorecard appears after the first ball.</p>;
  return (
    <>
      {!online && <p className="hint" role="status">Saved scorecard from {new Date(card.savedAt).toLocaleTimeString()}. It updates when you are back online.</p>}
      {card.innings.map((i) => (
        <section key={i.number} className="card-innings">
          <h2>{i.team} {i.runs}/{i.wickets} ({i.overs} ov)</h2>
          <table>
            <caption className="sr-only">{i.team} batting</caption>
            <thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead>
            <tbody>{i.batters.map((b) => (
              <tr key={b.name}><th scope="row">{b.name}<small>{b.out ?? 'not out'}</small></th><td>{b.runs}</td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td></tr>
            ))}</tbody>
          </table>
          <p className="hint">Extras: {i.extras}</p>
          <table>
            <caption className="sr-only">Bowling against {i.team}</caption>
            <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">W</th></tr></thead>
            <tbody>{i.bowlers.map((b) => (
              <tr key={b.name}><th scope="row">{b.name}</th><td>{b.overs}</td><td>{b.runs}</td><td>{b.wickets}</td></tr>
            ))}</tbody>
          </table>
        </section>
      ))}
    </>
  );
}

const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function WicketAlerts({ session, login, expired }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (pushSupported && session) navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setOn(!!s));
  }, [session]);

  if (!pushSupported) return null;

  const toggle = async () => {
    if (!session) return login();
    setBusy(true);
    setNote('');
    try {
      const registration = await navigator.serviceWorker.ready;
      const current = await registration.pushManager.getSubscription();
      if (on && current) {
        await api('/push/unsubscribe', { token: session.token, body: { endpoint: current.endpoint } });
        await current.unsubscribe();
        setOn(false);
      } else {
        if ((await Notification.requestPermission()) !== 'granted') throw new Error('Allow notifications in your browser settings to get alerts.');
        const { publicKey } = await api('/push/key');
        const subscription = current || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
        await api('/push/subscribe', { token: session.token, body: { subscription } });
        setOn(true);
        setNote('Alerts are on, at most one every 2 minutes.');
      }
    } catch (e) {
      if (e.status === 401) expired(); else setNote(e.message);
    } finally { setBusy(false); }
  };

  return (
    <div className="alerts">
      <button className="ghost" onClick={toggle} disabled={busy} aria-pressed={on}>{on ? 'Turn off wicket alerts' : 'Get wicket alerts'}</button>
      <span role="status">{note}</span>
    </div>
  );
}

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

/** Mic button: speech becomes a question. Hidden where the browser cannot listen. */
export function VoiceButton({ onQuestion, disabled }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  if (!Recognition) return null;

  const listen = () => {
    const rec = new Recognition();
    rec.lang = 'en-IN';
    rec.onresult = (e) => onQuestion(e.results[0][0].transcript.slice(0, 200));
    rec.onerror = (e) => setError(e.error === 'not-allowed' ? 'Allow the microphone to ask by voice.' : 'I did not catch that. Try again.');
    rec.onend = () => setListening(false);
    setError('');
    setListening(true);
    rec.start();
  };

  return (
    <>
      <button type="button" className="ghost mic" onClick={listen} disabled={disabled || listening} aria-label="Ask by voice">
        {listening ? 'Listening…' : '🎤'}
      </button>
      {error && <span className="error" role="alert">{error}</span>}
    </>
  );
}

export function speak(text) {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}
