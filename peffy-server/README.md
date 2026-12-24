# Peffy server

A refund agent for a made-up shop. The model only suggests an action; [Peffle](../README.md) decides whether it runs. Not published to npm.

```
message → model → JSON text → strict check → Peffle guard() → refund, hold or refuse
```

**Status: early demo.** There is no customer login, and everything is kept in memory, so a restart clears refunds and the ledger. It listens on `127.0.0.1` only. Don't put it on the internet yet.

## Run it
Needs Node 22.18 or later.
```bash
npm ci
cp .env.example .env     # then set MANAGER_TOKEN: openssl rand -hex 32
npm start
npm test
```

```bash
curl localhost:8787/chat -H 'content-type: application/json' -d '{"message":"refund order 1002"}'
```

## The model
Our own classifier (`src/classifier.ts`), about 527,000 parameters in a 534 KB file. It picks refund, look up, list or unclear. Plain code reads the order number, and replies are fixed text. Under 70% confidence, or with no single clear order number, Peffy asks instead of acting. It reads one message at a time and has no memory of earlier ones.

Retrain it with these cloned side by side in one folder (seed is fixed, takes under a minute):

| Dataset | Commit | Licence |
|---|---|---|
| [CLINC150](https://github.com/clinc/oos-eval) | `828f809` | CC BY 3.0 |
| [BANKING77](https://github.com/PolyAI-LDN/task-specific-datasets) | `57ec275` | CC BY 4.0 |
| [Bitext customer support](https://github.com/bitext/customer-support-llm-chatbot-training-dataset) | `72ea220` | CDLA-Sharing 1.0 |

```bash
npm run train -- ../../datasets
npm run evaluate -- ../../datasets --misses
```
We relabelled their categories to Peffy's four actions, added order numbers and typos, and mixed in our own patterns from `training/examples.ts`. The datasets themselves are not in this repo.

`training/challenge.json` is for testing only. Don't copy its messages into the training patterns, or the score stops meaning anything.

## Endpoints
Manager routes need `Authorization: Bearer <MANAGER_TOKEN>`. Bodies are JSON, with no extra fields.

| Route | Body | Does |
|---|---|---|
| `POST /chat` | `{ "message": "…" }` (1 to 200 characters) | Talks to Peffy. `status` is `done`, `held`, `refused` or `info` |
| `GET /manager/held` | | Refunds waiting for a decision |
| `POST /manager/held/:id` | `{ "approve": true }` | Approves or declines one |
| `POST /manager/kill` | `{ "killed": true }` | Switches Peffy off or on. Switching off cancels waiting refunds |
| `GET /manager/ledger` | | Peffle's last 100 decisions |

Errors are `{ "error": "…" }` with 400, 401, 404, 413, 415, 429 or 500. Limits per address each minute: 30 chats, 60 manager requests.

## Rules
- The policy is `policy.json`: ₹2,000 of refunds a day, and a manager for anything over ₹500. The day starts at midnight UTC.
- Amounts come from the order record. The model has no way to send one.
- Requests that fail the JSON or order-ownership checks never reach Peffle, so they aren't in its ledger.

## Before it goes public
Real customer and manager logins, a shared rate limiter, HTTPS, saved storage, and a Peffle release without the vulnerable `zod` 3.
