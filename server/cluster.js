// Optional Redis layer (set REDIS_URL) so several instances behave as one:
// pub/sub fan-out, a single simulator leader and shared rate limits.
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';

const CHANNEL = 'krikbuzz:events';
const LEADER = 'krikbuzz:leader';
const LEAD = `local v = redis.call('get', KEYS[1])
if not v then redis.call('set', KEYS[1], ARGV[1], 'PX', ARGV[2]) return 1 end
if v == ARGV[1] then redis.call('pexpire', KEYS[1], ARGV[2]) return 1 end
return 0`;
const LIMIT = `redis.call('zremrangebyscore', KEYS[1], 0, ARGV[1] - ARGV[2])
if redis.call('zcard', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
redis.call('zadd', KEYS[1], ARGV[1], ARGV[4])
redis.call('pexpire', KEYS[1], ARGV[2])
return 1`;

export function createCluster(url) {
  if (!url) return null;
  // family 0 allows the IPv6 private networks some hosts use.
  const options = { family: 0, maxRetriesPerRequest: 1 };
  const redis = new Redis(url, options);
  const sub = new Redis(url, options);
  for (const c of [redis, sub]) c.on('error', (e) => console.warn('redis', e.message));
  const id = randomUUID();

  return {
    async subscribe(handler) {
      sub.on('message', (_, raw) => handler(JSON.parse(raw)));
      await sub.subscribe(CHANNEL);
    },
    publish: (event) => redis.publish(CHANNEL, JSON.stringify(event)),
    // If Redis is unreachable every instance keeps bowling; the database key on (match, seq) stops doubles.
    lead: (ttlMs) => redis.eval(LEAD, 1, LEADER, id, ttlMs).then(Boolean, () => true),
    markWatched: () => redis.set('krikbuzz:watched', 1, 'EX', 12).catch(() => {}),
    watched: () => redis.exists('krikbuzz:watched').then(Boolean, () => false),
    limiter: (name, max, windowMs) => (key) =>
      redis.eval(LIMIT, 1, `krikbuzz:limit:${name}:${key}`, Date.now(), windowMs, max, randomUUID()).then(Boolean, () => true),
    async close() {
      if ((await redis.get(LEADER).catch(() => null)) === id) await redis.del(LEADER);
      redis.disconnect();
      sub.disconnect();
    },
  };
}
