// Web Push for wickets. The signing keys are created once and kept in the database.
import { generateVAPIDKeys, sendNotification } from 'web-push';

// The server posts to the address a browser gives it, so only real push services are accepted.
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
export function isPushEndpoint(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && PUSH_HOSTS.test(url.hostname);
  } catch { return false; }
}

const GAP_MS = 120000; // wickets fall often in the looping demo: at most one alert every 2 minutes

export async function createPush(db, subject = 'mailto:admin@example.com') {
  const fresh = generateVAPIDKeys();
  await db.query("INSERT INTO settings (key,value) VALUES ('vapid',$1) ON CONFLICT DO NOTHING", [fresh]);
  const { rows } = await db.query("SELECT value FROM settings WHERE key='vapid'");
  const keys = rows[0].value;
  const vapidDetails = { subject, ...keys };
  let last = 0;

  return {
    publicKey: keys.publicKey,
    async subscribe(userId, sub) {
      await db.query(
        'INSERT INTO push_subscriptions (endpoint,user_id,data) VALUES ($1,$2,$3) ON CONFLICT (endpoint) DO UPDATE SET user_id=$2, data=$3',
        [sub.endpoint, userId, { endpoint: sub.endpoint, keys: sub.keys }],
      );
    },
    unsubscribe: (userId, endpoint) => db.query('DELETE FROM push_subscriptions WHERE endpoint=$1 AND user_id=$2', [endpoint, userId]),
    async wicket(ball) {
      if (Date.now() - last < GAP_MS) return;
      last = Date.now();
      const { rows: subs } = await db.query('SELECT endpoint, data FROM push_subscriptions LIMIT 500');
      const payload = JSON.stringify({
        title: `Wicket! ${ball.battingTeam} ${ball.score.runs}/${ball.score.wickets}`,
        body: `${ball.striker} out, ${ball.dismissal}. Bowler: ${ball.bowler}.`,
      });
      await Promise.all(subs.map((s) => sendNotification(s.data, payload, { vapidDetails, TTL: 120, timeout: 5000 }).catch(async (e) => {
        if (e.statusCode === 404 || e.statusCode === 410) await db.query('DELETE FROM push_subscriptions WHERE endpoint=$1', [s.endpoint]);
        else console.warn('push', e.statusCode || e.message);
      })));
    },
  };
}
