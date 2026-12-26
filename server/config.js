import 'dotenv/config';

const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);
const prod = process.env.NODE_ENV === 'production';

export function loadConfig(overrides = {}) {
  const cfg = {
    port: num(process.env.PORT, 3000),
    databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/krikbuzz',
    jwtSecret: process.env.JWT_SECRET || (prod ? '' : 'dev-only-secret'),
    adminEmail: process.env.ADMIN_EMAIL || '',
    adminPassword: process.env.ADMIN_PASSWORD || '',
    ballIntervalMs: Math.min(num(process.env.BALL_INTERVAL_MS, 2000), 2900),
    ballRetention: num(process.env.BALL_RETENTION, 20000),
    autoSimulate: true,
    redisUrl: process.env.REDIS_URL || '',
    groqKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
    geminiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    commentaryPerMinute: num(process.env.LLM_COMMENTARY_PER_MIN, 12),
    ...overrides,
  };
  if (!cfg.jwtSecret) throw new Error('JWT_SECRET must be set in production');
  return cfg;
}
