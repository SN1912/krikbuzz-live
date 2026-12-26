import { useEffect, useState } from 'react';
import { useLive, nextOver } from './useLive.js';
import { Scoreboard, Feed } from './Score.jsx';
import { Predict, Leaders, Chat, Ask, Auth } from './Panels.jsx';
import { Scorecard, WicketAlerts } from './Extras.jsx';

const TABS = ['Live', 'Card', 'Predict', 'Leaders', 'Chat', 'Ask'];

function ThemeButton() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'dark');
  const next = theme === 'dark' ? 'light' : 'dark';
  const toggle = () => {
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try { localStorage.setItem('theme', next); } catch { /* private mode */ }
  };
  return (
    <button className="ghost theme" onClick={toggle} aria-label={`Switch to ${next} theme`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {theme === 'dark'
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19" /></>
          : <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />}
      </svg>
    </button>
  );
}

const DESKTOP = '(min-width: 960px)';

function useDesktop() {
  const [wide, setWide] = useState(() => matchMedia(DESKTOP).matches);
  useEffect(() => {
    const query = matchMedia(DESKTOP);
    const update = () => setWide(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

function Tabs({ tabs, label, render }) {
  const [tab, setTab] = useState(tabs[0]);
  const onKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
    setTab(next);
    document.getElementById(`tab-${next}`).focus();
  };
  return (
    <div className="group">
      <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKey} style={{ '--i': tabs.indexOf(tab), '--n': tabs.length }}>
        <span className="indicator" aria-hidden="true" />
        {tabs.map((t) => (
          <button key={t} id={`tab-${t}`} role="tab" aria-selected={tab === t} aria-controls={`panel-${tabs[0]}`}
            tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      <section id={`panel-${tabs[0]}`} role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <div key={tab} className="enter">{render(tab)}</div>
      </section>
    </div>
  );
}

function savedSession() {
  try { return JSON.parse(localStorage.getItem('session')); } catch { return null; }
}

export default function App() {
  const live = useLive();
  const desktop = useDesktop();
  const [session, setSession] = useState(savedSession);
  const [showAuth, setShowAuth] = useState(false);

  const signIn = (s) => {
    setSession(s);
    setShowAuth(false);
    try { s ? localStorage.setItem('session', JSON.stringify(s)) : localStorage.removeItem('session'); } catch { /* private mode */ }
  };
  const gate = { session, login: () => setShowAuth(true), expired: () => { signIn(null); setShowAuth(true); } };
  const latest = live.balls[0];
  const panel = (tab) => (
    <>
      {tab === 'Live' && <><WicketAlerts {...gate} /><Feed balls={live.balls} summary={live.summary} loading={live.status === 'loading'} /></>}
      {tab === 'Card' && <Scorecard online={live.status === 'live'} />}
      {tab === 'Predict' && <Predict {...gate} over={nextOver(live.match, latest)} board={live.board} />}
      {tab === 'Leaders' && <Leaders board={live.board} me={session?.user.id} />}
      {tab === 'Chat' && <Chat {...gate} messages={live.chat} />}
      {tab === 'Ask' && <Ask {...gate} />}
    </>
  );

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header>
        <h1><img src="/favicon.svg" alt="" />Krikbuzz <span>Live</span></h1>
        <ThemeButton />
        {session
          ? <button className="ghost" onClick={() => signIn(null)}>Log out {session.user.name}</button>
          : <button className="ghost" onClick={() => setShowAuth(true)}>Log in</button>}
      </header>

      {live.status !== 'live' && (
        <p className="banner" role="status">
          {live.status === 'loading' && 'Loading the match…'}
          {live.status === 'reconnecting' && 'Connection lost. Reconnecting; no ball will be missed.'}
          {live.status === 'error' && `${live.error} Retrying…`}
          {live.status === 'offline' && 'You are offline. Showing the last saved score; see the Card tab.'}
        </p>
      )}

      <main id="main">
        <Scoreboard match={live.match} latest={latest} balls={live.balls} online={live.status === 'live'} />
        {desktop ? (
          <div className="layout">
            <Tabs tabs={TABS.slice(0, 2)} label="Match" render={panel} />
            <Tabs tabs={TABS.slice(2)} label="Fan zone" render={panel} />
          </div>
        ) : <Tabs tabs={TABS} label="Match sections" render={panel} />}
      </main>
      <footer>Simulated match with fictional teams and players.</footer>
      {showAuth && <Auth onDone={signIn} onClose={() => setShowAuth(false)} />}
    </>
  );
}
