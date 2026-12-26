import { Pitch, Burst } from './Motion.jsx';

const mark = (b) => (b.wicket ? 'W' : b.extraType === 'wide' ? 'Wd' : b.extraType === 'noball' ? 'Nb' : b.extraType === 'legbye' ? 'Lb' : String(b.runsBat));
const kind = (b) => (b.wicket ? 'w' : b.runsBat === 6 ? 'six' : b.runsBat === 4 ? 'four' : '');

const initials = (name) => name.split(' ').map((w) => w[0]).join('');

export function Scoreboard({ match, latest, balls, online }) {
  if (!match) return <div className="board skeleton" aria-busy="true">Loading score…</div>;
  const s = latest?.score ?? match.score;
  const team = latest?.battingTeam ?? match.battingTeam;
  const need = s.target ? s.target - s.runs : null;
  const done = s.target ? s.runs / s.target : s.legalBalls / 120;
  const thisOver = latest
    ? balls.filter((b) => b.cycle === latest.cycle && b.innings === latest.innings && b.over === latest.over).reverse()
    : [];
  return (
    <div className="board">
      <p className="teams"><span className={online ? 'live-dot' : 'live-dot paused'}>{online ? 'Live' : 'Saved'}</span>{match.title} · {match.format}</p>
      <div className="headline">
        <span className="crest" aria-hidden="true">{initials(team)}</span>
        <p className="score">
          <span className="team">{team}</span>
          <strong key={`${s.runs}-${s.wickets}`} className="bump">{s.runs}/{s.wickets}</strong>
          <span>({s.overs} ov)</span>
        </p>
      </div>
      <p className="meta">
        Run rate {s.runRate.toFixed(2)}
        {s.target && ` · Target ${s.target}`}
        {need > 0 && !latest?.result && ` · Need ${need} from ${120 - s.legalBalls}`}
      </p>
      <div className="progress" role="progressbar" aria-label={s.target ? 'Chase progress' : 'Innings progress'}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(done * 100))}>
        <span style={{ transform: `scaleX(${Math.min(1, done)})` }} />
      </div>
      {latest && <Pitch ball={latest} />}
      {latest && <p className="meta">{latest.striker} & {latest.nonStriker} · {latest.bowler} bowling</p>}
      {thisOver.length > 0 && (
        <ol className="this-over" aria-label="This over">
          {thisOver.map((b) => <li key={b.seq} className={`chip ${kind(b)}`}>{mark(b)}</li>)}
        </ol>
      )}
      {latest?.result && <p className="result">{latest.result}. A new match starts now.</p>}
      <p className="sr-only" aria-live="polite">
        {latest && `${latest.wicket ? 'Wicket!' : `${latest.runs} runs.`} ${team} ${s.runs} for ${s.wickets} after ${s.overs} overs.`}
      </p>
      {latest && <Burst ball={latest} />}
    </div>
  );
}

export function Feed({ balls, summary, loading }) {
  if (loading) return <p className="empty">Fetching the latest balls…</p>;
  if (!balls.length) return <p className="empty">Waiting for the first ball.</p>;
  return (
    <>
      {summary && (
        <aside className="summary">
          <h2>Innings {summary.innings} summary</h2>
          <p>{summary.summary}</p>
          <ul>{summary.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </aside>
      )}
      <ol className="feed">
        {balls.map((b) => (
          <li key={b.seq}>
            <span className={`chip ${kind(b)}`}>{mark(b)}</span>
            <div>
              <p><b>{b.over - 1}.{b.ball}</b> {b.commentary ?? `${b.bowler} to ${b.striker}`}</p>
              <small>{b.battingTeam} {b.score.runs}/{b.score.wickets}</small>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
