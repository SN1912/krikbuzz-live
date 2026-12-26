const mark = (b) => (b.wicket ? 'W' : b.extraType === 'wide' ? 'Wd' : b.extraType === 'noball' ? 'Nb' : b.extraType === 'legbye' ? 'Lb' : String(b.runsBat));
const kind = (b) => (b.wicket ? 'w' : b.runsBat === 6 ? 'six' : b.runsBat === 4 ? 'four' : '');

export function Scoreboard({ match, latest }) {
  if (!match) return <div className="board skeleton" aria-busy="true">Loading score…</div>;
  const s = latest?.score ?? match.score;
  const team = latest?.battingTeam ?? match.battingTeam;
  const need = s.target ? s.target - s.runs : null;
  return (
    <div className="board">
      <p className="teams">{match.title} · {match.format}</p>
      <p className="score">
        <span className="team">{team}</span>
        <strong>{s.runs}/{s.wickets}</strong>
        <span>({s.overs} ov)</span>
      </p>
      <p className="meta">
        Run rate {s.runRate.toFixed(2)}
        {s.target && ` · Target ${s.target}`}
        {need > 0 && !latest?.result && ` · Need ${need} from ${120 - s.legalBalls}`}
      </p>
      {latest && <p className="meta">{latest.striker} & {latest.nonStriker} · {latest.bowler} bowling</p>}
      {latest?.result && <p className="result">{latest.result}. A new match starts now.</p>}
      <p className="sr-only" aria-live="polite">
        {latest && `${latest.wicket ? 'Wicket!' : `${latest.runs} runs.`} ${team} ${s.runs} for ${s.wickets} after ${s.overs} overs.`}
      </p>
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
