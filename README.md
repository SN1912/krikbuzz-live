# Krikbuzz Live

A real-time cricket match centre. A built-in simulator plays an endless T20 match (`demo`), and every ball reaches all connected fans over WebSocket.

**Live demo:** https://krikbuzz-live-production-4dc858bd.up.railway.app

## Bonus features
- **Offline scorecard (PWA):** installable; the app and the last saved scorecard open without a network (Card tab).
- **Wicket push notifications:** log in, then "Get wicket alerts" on the Live tab. At most one every 2 minutes.
- **Voice "Ask the match":** the mic button on the Ask tab (browsers with speech recognition, such as Chrome). The answer is read aloud.

## Run locally
Needs Node 20+ and PostgreSQL.

    npm install
    # create a .env file with: DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, GEMINI_API_KEY or GROQ_API_KEY
    npm run build
    npm start               # http://localhost:3000

Tables are created automatically. AI keys are optional: without them commentary uses templates, moderation uses the word list and "Ask" uses rules.

## Test

    npm test                                        # unit + API/WebSocket tests (needs a krikbuzz_test database)
    npm run loadtest -- https://your-app-url 50 30  # 50 clients, 30 seconds

Set `TEST_DATABASE_URL` to use another test database. The tests empty that database.

## Architecture

    simulator -> engine (pure rules) -> Postgres (ball + state, one statement) -> WebSocket hub -> fans
                                              \-> commentary, scoring, summaries (in the background)

| File | Job |
|---|---|
| `server/engine.js` | Cricket rules and prediction scoring |
| `server/match.js` | Ticks the simulator, saves and broadcasts |
| `server/hub.js` | WebSocket fan-out and replay |
| `server/ask.js` | Grounded question answering |
| `server/app.js` | REST API, auth, roles |
| `client/src` | React mobile-first UI |

## Scaling out (Redis)
Set `REDIS_URL` and start two or more instances against the same database. Balls, chat and leaderboard updates travel over Redis pub/sub, one instance holds a short lease and runs the simulator, and rate limits are shared. If the leader stops, another takes over. `test/cluster.test.js` runs two instances together.

## API
| Route | Access |
|---|---|
| `GET /api/health` | open |
| `POST /api/auth/signup`, `/login` | open |
| `GET /api/matches`, `/api/matches/:id/balls?since=` | open |
| `GET /api/matches/:id/leaderboard`, `/chat`, `/summaries` | open |
| `POST /api/matches/:id/predictions`, `/chat`, `/ask` | logged in |
| `GET /api/matches/:id/scorecard`, `/api/push/key` | open |
| `POST /api/push/subscribe`, `/unsubscribe` | logged in |
| `POST /api/matches/:id/simulate` `{count: 1-36}` | admin |
| `WS /ws?matchId=demo&since=<seq>` | open |

Errors: 400 bad input, 401 not logged in, 403 not admin, 409 locked or duplicate prediction, 422 abusive message, 429 rate limit.

## Rules and choices
- Overs are numbered 1-20 in the API. The feed shows the usual `0.1` ball notation.
- Predictions are open only for the next over that has not started. Runs include extras. Exact bucket scores 10, a neighbouring bucket 3.
- `seq` never resets, even when the match restarts or the server reboots.
- The last 20,000 balls are kept (`BALL_RETENTION`), so `since` can replay about the last 11 hours.
- Admins are created only from `ADMIN_EMAIL` / `ADMIN_PASSWORD`; signup always creates a fan.

## Walkthrough answers
**How does a reconnecting fan get missed balls?** The client remembers the last `seq` and reconnects with `since`. The server first adds the socket to the room and holds live messages, then sends the stored balls after `since`, then releases held balls newer than the last one sent. So there is no gap and no duplicate.

**How is the AI stopped from inventing stats?** For questions, the model only picks a category from a fixed list; the server calculates the numbers from stored balls and writes the sentence, or refuses. For commentary and summaries, a line containing a number that is not in the input is thrown away and a template is used.

**What breaks first at 100,000 fans?** With one instance, WebSocket fan-out (CPU, memory and bandwidth) goes first, and chat makes it much worse because messages multiply with users. Next are reconnect storms replaying from the database. Fixes: several instances with the built-in Redis layer, a cache of recent balls in memory, chat batching and sampling, and a queue for AI work.

## Known limits
- Without `REDIS_URL` it runs as a single instance and rate limits are held in memory.
- The word list covers common English and Hindi abuse; other cases depend on the AI check, which is skipped if the provider is unavailable.
- Free AI tiers have limits, so commentary is AI-written only while fans are connected and within a per-minute budget; a few balls share one request, so a line can arrive a few seconds after the ball.

Built with help from Claude (Anthropic).
