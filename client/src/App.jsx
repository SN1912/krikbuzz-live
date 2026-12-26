import { useState } from 'react';
import { useLive, nextOver } from './useLive.js';
import { Scoreboard, Feed } from './Score.jsx';
import { Predict, Leaders, Chat, Ask, Auth } from './Panels.jsx';

const TABS = ['Live', 'Predict', 'Leaders', 'Chat', 'Ask'];

function savedSession() {
  try { return JSON.parse(localStorage.getItem('session')); } catch { return null; }
}

export default function App() {
  const live = useLive();
  const [tab, setTab] = useState('Live');
  const [session, setSession] = useState(savedSession);
  const [showAuth, setShowAuth] = useState(false);

  const signIn = (s) => {
    setSession(s);
    setShowAuth(false);
    try { s ? localStorage.setItem('session', JSON.stringify(s)) : localStorage.removeItem('session'); } catch { /* private mode */ }
  };
  const onKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length];
    setTab(next);
    document.getElementById(`tab-${next}`).focus();
  };
  const gate = { session, login: () => setShowAuth(true), expired: () => { signIn(null); setShowAuth(true); } };
  const latest = live.balls[0];

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header>
        <h1>Krikbuzz <span>Live</span></h1>
        {session
          ? <button className="ghost" onClick={() => signIn(null)}>Log out {session.user.name}</button>
          : <button className="ghost" onClick={() => setShowAuth(true)}>Log in</button>}
      </header>

      {live.status !== 'live' && (
        <p className="banner" role="status">
          {live.status === 'loading' && 'Loading the match…'}
          {live.status === 'reconnecting' && 'Connection lost. Reconnecting; no ball will be missed.'}
          {live.status === 'error' && `${live.error} Retrying…`}
        </p>
      )}

      <main id="main">
        <Scoreboard match={live.match} latest={latest} balls={live.balls} />
        <div className="tabs" role="tablist" aria-label="Match sections" onKeyDown={onKey} style={{ '--i': TABS.indexOf(tab) }}>
          <span className="indicator" aria-hidden="true" />
          {TABS.map((t) => (
            <button key={t} id={`tab-${t}`} role="tab" aria-selected={tab === t} aria-controls="panel"
              tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
        <section id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          <div key={tab} className="enter">
            {tab === 'Live' && <Feed balls={live.balls} summary={live.summary} loading={live.status === 'loading'} />}
            {tab === 'Predict' && <Predict {...gate} over={nextOver(live.match, latest)} board={live.board} />}
            {tab === 'Leaders' && <Leaders board={live.board} me={session?.user.id} />}
            {tab === 'Chat' && <Chat {...gate} messages={live.chat} />}
            {tab === 'Ask' && <Ask {...gate} />}
          </div>
        </section>
      </main>
      {showAuth && <Auth onDone={signIn} onClose={() => setShowAuth(false)} />}
    </>
  );
}
