# Krikbuzz Live

![tests](https://github.com/SN1912/krikbuzz-live/actions/workflows/test.yml/badge.svg)

A real-time cricket match centre. A built-in simulator plays an endless T20 match (`demo`), and every ball reaches all connected fans over WebSocket.

**Live demo:** https://krikbuzz-live-production-4dc858bd.up.railway.app

| Desktop | Mobile |
|---|---|
| <img src="docs/desktop.png" alt="Desktop layout: scoreboard above the ball feed and fan zone" width="600"> | <img src="docs/mobile.png" alt="Mobile layout: scoreboard, tabs and innings summary" width="220"> |

## Features
- Live scoreboard and ball-by-ball feed, with gap-free replay after a reconnect
- Over predictions with server-side locking and a live leaderboard
- Fan chat with a rate limit and two-layer moderation
- AI commentary, innings summaries and grounded "Ask the match"
- Installable app with offline scorecard, wicket push notifications and voice questions
- Optional Redis layer for running several instances

**Stack:** React, Vite, Node.js, Express, `ws`, PostgreSQL, Redis (optional)

## Run locally
Needs Node 20+ and PostgreSQL.

    git clone https://github.com/SN1912/krikbuzz-live.git
    cd krikbuzz-live
    npm install
    cp .env.example .env    # then edit it
    npm run build
    npm start               # http://localhost:3000

On Windows PowerShell, `cp` works the same way. Tables are created automatically.

## Test logins
| Role | Email | Password |
|---|---|---|
| Fan | `fan@krikbuzz.demo` | `FanDemo@2026` |

You can also sign up as a new fan. The admin password is not published in this public repository; it is available to reviewers on request.

## Feature status
| Item | Status |
|---|---|
| M1 auth and roles, M2 live feed, M3 realtime, M4 predictions | Done, covered by automated tests |
| M5 fan chat with rate limit and moderation | Done; word list is tested, AI check depends on the provider |
| M6 AI commentary and "Ask the match" | Done, with template and rule fallbacks when the AI is slow or unavailable |
| M7 product quality | Responsive layout, loading, empty and error states, keyboard tabs, screen reader announcements |
| G1 Redis scale-out | Built and tested with two instances locally |
| G2 innings summary | Done |
| Bonus: offline PWA scorecard | Tested in a headless browser |
| Bonus: wicket push, voice Ask | Implemented; not yet verified on a physical device |

## AI usage log
| Date | Tool | Used for |
|---|---|---|
| 26 Dec 2026 | Claude (Anthropic) | Analysed the brief and wrote the application code, tests and documentation |
| 26 Dec 2026 | Me | Chose features and design changes, set up GitHub, Neon and Railway, deployed, and ran the live load tests |
| At runtime | Gemini (Groq supported) | Commentary, moderation, question classification and summaries |

Architecture, data model and trade-offs: [ARCHITECTURE.md](ARCHITECTURE.md).

## Test

    npm test                                        # unit + API/WebSocket tests (needs a krikbuzz_test database)
    npm run loadtest -- https://your-app-url 50 30  # 50 clients, 30 seconds

Set `TEST_DATABASE_URL` to use another test database. The tests empty that database.

## Load test result
Run against the live deployment on 26 Dec 2026: 50 clients, 0 missed balls, 0 sequence gaps. The spread between the first and last client receiving a ball was 35 ms and 483 ms in two runs before and after adding Redis support; one other run measured 981 ms.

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

## Scaling out (Redis)
Set `REDIS_URL` and start two or more instances against the same database. Balls, chat and leaderboard updates travel over Redis pub/sub, one instance holds a short lease and runs the simulator, and rate limits are shared. If the leader stops, another takes over. `test/cluster.test.js` runs two instances together.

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


