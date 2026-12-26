CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL,
  seq BIGINT NOT NULL,
  cycle INT NOT NULL,
  innings INT NOT NULL,
  over_no INT NOT NULL,
  data JSONB NOT NULL,
  commentary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)
);
CREATE INDEX IF NOT EXISTS balls_over ON balls (match_id, cycle, innings, over_no);
CREATE TABLE IF NOT EXISTS match_state (
  match_id TEXT PRIMARY KEY,
  seq BIGINT NOT NULL,
  state JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS predictions (
  id SERIAL PRIMARY KEY,
  match_id TEXT NOT NULL,
  user_id INT NOT NULL REFERENCES users(id),
  cycle INT NOT NULL,
  innings INT NOT NULL,
  over_no INT NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
  points INT,
  runs INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, user_id, cycle, innings, over_no)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id SERIAL PRIMARY KEY,
  match_id TEXT NOT NULL,
  user_id INT NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS summaries (
  match_id TEXT NOT NULL,
  cycle INT NOT NULL,
  innings INT NOT NULL,
  summary TEXT NOT NULL,
  highlights JSONB NOT NULL,
  PRIMARY KEY (match_id, cycle, innings)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  data JSONB NOT NULL
);
