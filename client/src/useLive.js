import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const KEEP = 60;

/** Loads the recent history, then follows the socket. Reconnects with the last seq it has seen. */
export function useLive() {
  const [state, setState] = useState({ match: null, balls: [], chat: [], board: [], summary: null, status: 'loading', error: null });
  const lastSeq = useRef(null);

  useEffect(() => {
    let ws, retry, stopped = false, attempt = 0;
    const patch = (fn) => setState((s) => ({ ...s, ...fn(s) }));

    function apply(msg) {
      if (msg.type === 'ball') {
        if (msg.seq <= lastSeq.current) return; // duplicate
        lastSeq.current = msg.seq;
        patch((s) => ({ balls: [msg, ...s.balls].slice(0, KEEP) }));
      } else if (msg.type === 'commentary') {
        patch((s) => ({ balls: s.balls.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b)) }));
      } else if (msg.type === 'chat') {
        patch((s) => ({ chat: s.chat.some((c) => c.id === msg.id) ? s.chat : [...s.chat, msg].slice(-100) }));
      } else if (msg.type === 'leaderboard') patch(() => ({ board: msg.leaderboard }));
      else if (msg.type === 'summary') patch(() => ({ summary: msg }));
    }

    function connect() {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws?matchId=demo&since=${lastSeq.current}`);
      ws.onopen = () => {
        attempt = 0;
        patch(() => ({ status: 'live' }));
        api('/matches/demo/chat').then((d) => patch(() => ({ chat: d.messages }))).catch(() => {});
      };
      ws.onmessage = (e) => apply(JSON.parse(e.data));
      ws.onclose = () => {
        if (stopped) return;
        patch(() => ({ status: 'reconnecting' }));
        retry = setTimeout(connect, Math.min(1000 * 2 ** attempt++, 10000) * (0.5 + Math.random() / 2));
      };
    }

    async function load() {
      try {
        const match = await api('/matches/demo');
        const [{ balls }, { leaderboard }, { summaries }] = await Promise.all([
          api(`/matches/demo/balls?since=${Math.max(0, match.seq - KEEP)}`),
          api('/matches/demo/leaderboard'),
          api('/matches/demo/summaries'),
        ].map((p) => (navigator.onLine ? p : p.catch(() => ({ balls: [], leaderboard: [], summaries: [] })))));
        if (stopped) return;
        lastSeq.current = balls.at(-1)?.seq ?? match.seq;
        patch(() => ({ match, balls: balls.reverse(), board: leaderboard, summary: summaries[0] ?? null, error: null }));
        if (navigator.onLine) connect();
        else {
          patch(() => ({ status: 'offline' }));
          addEventListener('online', load, { once: true });
        }
      } catch (e) {
        if (stopped) return;
        patch(() => ({ status: 'error', error: e.message }));
        retry = setTimeout(load, 3000);
      }
    }
    load();
    // Keep the offline copy of the score and scorecard fresh (the service worker stores the replies).
    const keep = setInterval(() => {
      if (!navigator.onLine || !navigator.serviceWorker?.controller) return;
      api('/matches/demo').catch(() => {});
      api('/matches/demo/scorecard').catch(() => {});
    }, 10000);
    const offline = () => ws?.close();
    addEventListener('offline', offline);
    return () => { stopped = true; clearInterval(keep); clearTimeout(retry); ws?.close(); removeEventListener('offline', offline); };
  }, []);

  return state;
}

/** The first over that has not started, worked out from the latest ball. */
export function nextOver(match, latest) {
  if (!latest) return match?.nextOver ?? null;
  if (latest.inningsEnd) return { innings: latest.innings === 1 ? 2 : 1, over: 1 };
  if (latest.over < 20) return { innings: latest.innings, over: latest.over + 1 };
  return { innings: latest.innings === 1 ? 2 : 1, over: 1 };
}
