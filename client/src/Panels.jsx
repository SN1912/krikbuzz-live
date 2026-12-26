import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { VoiceButton, speak } from './Extras.jsx';

/** Shared busy/error handling for every action that calls the server. */
function useAction(expired) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) {
      if (e.status === 401 && expired) expired();
      else setError(e.message);
    } finally { setBusy(false); }
  };
  return { busy, error, run };
}
const Error_ = ({ text }) => (text ? <p className="error" role="alert">{text}</p> : null);
const NeedLogin = ({ login, to }) => <p className="empty"><button onClick={login}>Log in</button> to {to}.</p>;

export function Predict({ session, login, expired, over }) {
  const [mine, setMine] = useState(null);
  const { busy, error, run } = useAction(expired);
  const key = over && `${over.innings}-${over.over}`;

  useEffect(() => {
    if (session) api('/matches/demo/predictions/mine', { token: session.token }).then((d) => setMine(d.predictions)).catch(() => setMine([]));
  }, [session, key]);

  if (!session) return <NeedLogin login={login} to="predict the next over" />;
  if (!over) return <p className="empty">Loading…</p>;
  const picked = mine?.[0]?.innings === over.innings && mine?.[0]?.over === over.over && mine[0].points === null ? mine[0].bucket : null;

  const predict = (bucket) => run(async () => {
    await api('/matches/demo/predictions', { token: session.token, body: { ...over, bucket } });
    setMine((m) => [{ ...over, bucket, points: null }, ...(m || [])]);
  });

  return (
    <>
      <h2>Runs in over {over.over}, innings {over.innings}</h2>
      <p className="hint">Locks when the over starts. Exact range: 10 points. Next range: 3.</p>
      <div className="buckets">
        {['0-5', '6-10', '11+'].map((b) => (
          <button key={b} disabled={busy || !!picked} aria-pressed={picked === b} onClick={() => predict(b)}>{b}</button>
        ))}
      </div>
      {picked && <p role="status">Locked in: {picked} runs.</p>}
      <Error_ text={error} />
      <h3>Your recent picks</h3>
      {!mine?.length ? <p className="empty">No predictions yet.</p> : (
        <ul className="rows">
          {mine.map((p, i) => (
            <li key={i}><span>Inn {p.innings}, over {p.over}: {p.bucket}</span>
              <b>{p.points === null ? (p === mine[0] ? 'Pending' : '—') : `+${p.points}`}</b></li>
          ))}
        </ul>
      )}
    </>
  );
}

export function Leaders({ board, me }) {
  if (!board.length) return <p className="empty">No one has predicted yet. Be the first.</p>;
  return (
    <table>
      <caption className="sr-only">Prediction leaderboard</caption>
      <thead><tr><th scope="col">Rank</th><th scope="col">Fan</th><th scope="col">Points</th></tr></thead>
      <tbody>
        {board.map((r) => <tr key={r.userId} className={r.userId === me ? 'me' : ''}><td>{r.rank}</td><td>{r.name}</td><td>{r.points}</td></tr>)}
      </tbody>
    </table>
  );
}

export function Chat({ session, login, expired, messages }) {
  const [text, setText] = useState('');
  const list = useRef(null);
  const { busy, error, run } = useAction(expired);
  useEffect(() => { list.current?.scrollTo(0, list.current.scrollHeight); }, [messages]);

  const send = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    run(async () => {
      await api('/matches/demo/chat', { token: session.token, body: { text } });
      setText('');
    });
  };

  return (
    <>
      <ul className="chat" ref={list} role="log" aria-label="Fan chat" tabIndex={0}>
        {!messages.length && <li className="empty">No messages yet. Say something about the match.</li>}
        {messages.map((m) => <li key={m.id}><b>{m.name}</b> {m.text}</li>)}
      </ul>
      <Error_ text={error} />
      {session ? (
        <form className="send" onSubmit={send}>
          <label className="sr-only" htmlFor="msg">Message</label>
          <input id="msg" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Cheer for your team" />
          <button disabled={busy}>Send</button>
        </form>
      ) : <NeedLogin login={login} to="chat" />}
    </>
  );
}

const SAMPLES = ['Who is the top scorer?', 'What is the score?', 'How many sixes so far?'];

export function Ask({ session, login, expired }) {
  const [q, setQ] = useState('');
  const [log, setLog] = useState([]);
  const { busy, error, run } = useAction(expired);
  const ask = (question, aloud = false) => run(async () => {
    const { answer } = await api('/matches/demo/ask', { token: session.token, body: { question } });
    if (aloud) speak(answer); // spoken questions get spoken answers
    setLog((l) => [{ question, answer }, ...l].slice(0, 10));
    setQ('');
  });

  if (!session) return <NeedLogin login={login} to="ask about the match" />;
  return (
    <>
      <form className="send" onSubmit={(e) => { e.preventDefault(); if (q.trim()) ask(q.trim()); }}>
        <label className="sr-only" htmlFor="q">Your question</label>
        <input id="q" value={q} maxLength={200} onChange={(e) => setQ(e.target.value)} placeholder="Ask the match" />
        <VoiceButton disabled={busy} onQuestion={(heard) => ask(heard, true)} />
        <button disabled={busy}>{busy ? 'Checking…' : 'Ask'}</button>
      </form>
      <div className="samples">{SAMPLES.map((s) => <button key={s} className="ghost" disabled={busy} onClick={() => ask(s)}>{s}</button>)}</div>
      <Error_ text={error} />
      <div aria-live="polite">
        {!log.length && <p className="empty">Answers come only from this match's recorded balls.</p>}
        {log.map((x, i) => <article key={log.length - i} className="qa"><b>{x.question}</b><p>{x.answer}</p></article>)}
      </div>
    </>
  );
}

export function Auth({ onDone, onClose }) {
  const [mode, setMode] = useState('login');
  const dialog = useRef(null);
  const { busy, error, run } = useAction();
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);

  const submit = (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    run(async () => onDone(await api(`/auth/${mode}`, { body })));
  };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="auth-title">
      <h2 id="auth-title">{mode === 'login' ? 'Log in' : 'Create account'}</h2>
      <form onSubmit={submit}>
        {mode === 'signup' && <label>Name<input name="name" required maxLength={50} autoComplete="name" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={6} maxLength={72}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        <Error_ text={error} />
        <button disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'}</button>
      </form>
      <button className="ghost" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
        {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
      </button>
      <button className="ghost" onClick={onClose}>Close</button>
    </dialog>
  );
}
