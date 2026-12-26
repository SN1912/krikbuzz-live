import { useRef } from 'react';

const shot = (b) => (b.wicket ? 'wicket' : b.runsBat === 6 ? 'six' : b.runsBat === 4 ? 'four' : b.runsBat ? 'run' : 'dot');
const WORDS = { four: 'FOUR', six: 'SIX', wicket: 'WICKET' };

/** Decorative replay of the latest delivery. The score itself is announced separately. */
export function Pitch({ ball }) {
  const kind = ball ? shot(ball) : 'dot';
  return (
    <svg className={`pitch ${kind}`} viewBox="0 0 320 76" aria-hidden="true">
      <rect className="strip" x="20" y="48" width="280" height="12" rx="3" />
      <line className="crease" x1="54" y1="46" x2="54" y2="62" />
      <line className="crease" x1="266" y1="46" x2="266" y2="62" />
      {[30, 278].map((x) => (
        <g key={`${x}-${ball?.seq}`} className={`stumps ${x > 200 ? 'struck' : ''}`}>
          {[0, 5, 10].map((dx) => <rect key={dx} x={x + dx} y="30" width="2.5" height="20" rx="1" />)}
        </g>
      ))}
      <g key={ball?.seq} className="flight-x"><g className="flight-y">
        <circle className="trail" cx="44" cy="40" r="4" />
        <circle className="seam" cx="50" cy="40" r="6" />
      </g></g>
    </svg>
  );
}

/** Big FOUR / SIX / WICKET graphic. Skips the ball that was already there when the page opened. */
export function Burst({ ball }) {
  const first = useRef(ball.seq);
  const word = WORDS[shot(ball)];
  if (!word || ball.seq === first.current) return null;
  return (
    <div key={ball.seq} className={`burst ${shot(ball)}`} aria-hidden="true">
      <i /><i /><strong>{word}</strong>
    </div>
  );
}
