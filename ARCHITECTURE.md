# Architecture

## Diagram

```mermaid
flowchart LR
  Sim[Simulator + engine] -->|ball| Match[match.js]
  Match -->|ball and state, one statement| DB[(PostgreSQL)]
  Match --> Hub[WebSocket hub]
  Hub -->|balls, chat, leaderboard| Fans[React clients]
  Fans -->|REST| API[Express API]
  API --> DB
  Match -.background.-> AI[LLM: Gemini or Groq]
  API -.moderation, question type.-> AI
  Match -.wickets.-> Push[Web Push]
  Hub <-.optional pub/sub.-> Redis[(Redis)]
```

## Life of a ball
1. `engine.js` applies a delivery to the match state. It is pure code with no I/O.
2. `match.js` saves the ball and the new state in one SQL statement.
3. The hub broadcasts it with its sequence number.
4. Commentary, prediction scoring, summaries and push alerts run afterwards, so none of them delays the score.

## Reconnect replay
The socket joins the room first and holds live messages. The server sends stored balls after `since`, then releases held balls newer than the last one sent.

## Data model

| Table | Key | Holds |
|---|---|---|
| `users` | `id`, unique `email` | name, password hash, role |
| `balls` | `(match_id, seq)` | cycle, innings, over, ball details (JSON), commentary |
| `match_state` | `match_id` | latest `seq` and engine state |
| `predictions` | unique `(match_id, user_id, cycle, innings, over_no)` | bucket, points, over runs |
| `chat_messages` | `id` | user, text, time |
| `summaries` | `(match_id, cycle, innings)` | summary and highlights |
| `push_subscriptions` | `endpoint` | user and browser subscription |
| `settings` | `key` | push signing keys |

`cycle` counts restarts of the looping demo, so over 1 of one match never collides with over 1 of the next.

## Trade-offs

| Choice | Why | Cost |
|---|---|---|
| One service for API, WebSocket and pages | Simple to deploy | They scale together |
| State stored beside each ball | Survives restarts; followers can reload it | One extra row write per ball |
| Redis optional | Works with no extra service | Two code paths to test |
| AI never computes numbers | No invented statistics in answers | Only a fixed set of question types |
| Commentary batched | Stays within free-tier limits | A line can arrive a few seconds late |
| Template fallback | The feed never waits on AI | Some lines are repetitive |
| Last 20,000 balls kept | Fits a free database | Older balls cannot be replayed |

## Security
Passwords are hashed with bcrypt. Tokens are signed JWTs, and the role is read from the database on each request. SQL uses parameters. Push subscriptions are accepted only for known push services.

## Limits at large scale
WebSocket fan-out, especially chat, would break first. Next steps: more instances, chat batching or sampling, an in-memory cache of recent balls, and a job queue for AI. Only 50 clients have been load tested.
