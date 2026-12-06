# API guide

The local API listens at `http://localhost:4000/api`. Except health and login, send `Authorization: Bearer <token>`. JSON request bodies use `Content-Type: application/json`.

## Login

```http
POST /api/auth/login
{"email":"reviewer@yubi.local","password":"<server startup password>"}
```

The response contains a short-lived token and user object. The frontend keeps the token in session storage and removes it on logout.

## Ingest a transcript

```json
{
  "callId":"call-2026-0001",
  "occurredAt":"2026-12-05T10:30:00.000Z",
  "agent":{"id":"agent-12","name":"M. Shah"},
  "channel":"voice",
  "messages":[
    {"id":"m1","speaker":"agent","timestamp":"2026-12-05T10:30:01.000Z","text":"I can explain the risks, but I cannot guarantee a return."},
    {"id":"m2","speaker":"customer","timestamp":"2026-12-05T10:30:08.000Z","text":"Understood."}
  ]
}
```

Send this to `POST /api/calls`. The response is `202` for a new call and `200` for a duplicate. `POST /api/calls/upload` accepts one call, `{ "calls": [...] }`, or an array of up to 100 JSON calls. Malformed entries are reported individually; valid calls are queued.

## Review

Fetch `GET /api/calls/:id` for the original messages, findings and audit history. Then send:

```json
{"action":"confirmed","comment":"Evidence checked against message m1."}
```

to `PATCH /api/calls/:id/violations/:violationId/review`. Allowed actions are `confirmed`, `rejected` and `needs_review`. Confirmation is rejected unless the evidence is traceable to the referenced original message.

## Filters

`GET /api/calls` supports `page`, `limit` (max 100), `q`, `status`, `severity`, `category`, `reviewStatus`, `from` and `to` ISO timestamps. The CSV report route accepts the same search and finding filters.
