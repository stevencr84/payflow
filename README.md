# @payflow

A payment gateway written in TypeScript as an npm-workspaces monorepo. Merchants submit card
payments over HTTP. The gateway validates them, sends them to an acquiring bank, receives the
outcome through a signed webhook, and records every money movement in a double-entry ledger.

## Packages

| Package                       | Responsibility                                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@payflow/domain`             | The `Payment` aggregate and its state machine, the `Money`/`Currency` value types (integer minor units), Luhn and card-expiry validation, and domain events. No I/O. |
| `@payflow/ledger`             | A double-entry ledger with balanced-transaction invariants, capture and refund postings, account balances, and an in-memory journal store.                           |
| `@payflow/acquirer-simulator` | A mock acquiring bank with configurable latency, simulated timeouts and 502s, and HMAC-signed async webhooks that are retried on failure.                            |
| `@payflow/gateway-api`        | A Fastify HTTP API with Zod validation, API-key auth, idempotency-key middleware, use cases, and SQLite or in-memory storage.                                        |

Dependencies point inward: `gateway-api` → `ledger` → `domain`, and `gateway-api` → `acquirer-simulator`.
Inside `gateway-api`, the `application/` layer depends only on ports. `infrastructure/` and
`http/` are adapters, and `gateway.ts` is the composition root.

## Payment lifecycle

```mermaid
stateDiagram-v2
  [*] --> initiated
  initiated --> processing: submitted to acquirer
  processing --> authorized: webhook approved
  processing --> declined: webhook declined
  processing --> failed: acquirer 502
  authorized --> partially_refunded: partial refund
  authorized --> refunded: full refund
  partially_refunded --> partially_refunded: partial refund
  partially_refunded --> refunded: remaining refund
```

1. `POST /v1/payments` validates the request and creates the payment. It persists the payment
   as `processing` **before** calling the acquirer, because the webhook can arrive before the
   call returns.
2. The acquirer acknowledges the request. The outcome arrives later on
   `POST /v1/webhooks/acquirer` (HMAC-SHA256 signed) and moves the payment to `authorized` or
   `declined`.
3. If the acquirer times out, the payment stays `processing` and the webhook settles it. If the
   acquirer returns a 502, the payment is marked `failed`.
4. Authorized payments and refunds are posted to the ledger. A capture debits the acquirer
   receivable and credits the merchant payable. A refund reverses that, in full or in part.

## API

All `/v1/payments*` routes require `Authorization: Bearer <api key>`. Mutating routes require an
`Idempotency-Key` header.

| Method | Path                       | Notes                                                                                                          |
| ------ | -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `POST` | `/v1/payments`             | `202 Accepted` with a `Location` header. The response includes only the masked card (brand and last 4 digits). |
| `GET`  | `/v1/payments/:id`         | Scoped to the calling merchant. Other merchants' payments return `404`.                                        |
| `POST` | `/v1/payments/:id/refunds` | `{ "amountMinor": 500 }`. Partial refunds are allowed up to the captured amount.                               |
| `POST` | `/v1/webhooks/acquirer`    | Called by the acquirer. Duplicate deliveries are acknowledged and ignored.                                     |
| `GET`  | `/health`                  | Liveness check.                                                                                                |

Error status codes: `400` for malformed input (Zod), `401` for auth or signature failures, `404`
for unknown resources, `409` when a request with the same idempotency key is still in progress or
the payment was modified concurrently (`payment_modified_concurrently`, safe to retry with the same
key), and `422` for domain rule violations (bad Luhn, expired card, refund over the limit, invalid
transition) or for reusing an idempotency key with a different payload.

```bash
curl -X POST localhost:3000/v1/payments \
  -H 'Authorization: Bearer sk_demo' -H 'Idempotency-Key: order-1001' -H 'Content-Type: application/json' \
  -d '{"amountMinor":2500,"currency":"GBP","card":{"number":"4242424242424242","expiryMonth":12,"expiryYear":2030,"cvc":"123","holderName":"Ada Lovelace"}}'
```

### Simulator test cards

| Card number        | Behaviour                                                        |
| ------------------ | ---------------------------------------------------------------- |
| `4242424242424242` | Approved by webhook (also the default for any other valid card). |
| `4000000000000002` | Declined by webhook (`card_declined`).                           |
| `4000000000000119` | Synchronous timeout, then approved by webhook.                   |
| `4000000000000507` | `502 Bad Gateway`. No webhook is sent.                           |

## Development

Requires Node.js 22.12+ (see `.nvmrc`).

```bash
npm install
npm run check        # format check, lint, typecheck, tests
npm run build        # tsc -b project references → packages/*/dist
API_KEYS=sk_demo:merchant_demo ACQUIRER_WEBHOOK_SECRET=whsec_demo_0123456789 npm start
```

| Variable                      | Default                     | Description                               |
| ----------------------------- | --------------------------- | ----------------------------------------- |
| `API_KEYS`                    | required                    | `key:merchantId` pairs, comma-separated.  |
| `ACQUIRER_WEBHOOK_SECRET`     | required (≥16 chars)        | Shared HMAC secret for webhooks.          |
| `STORAGE`                     | `sqlite`                    | `sqlite` or `memory`.                     |
| `SQLITE_PATH`                 | `./data/payflow.db`         | SQLite file path.                         |
| `ACQUIRER_LATENCY_MS`         | `50`                        | Simulated acquirer response latency.      |
| `ACQUIRER_WEBHOOK_DELAY_MS`   | `250`                       | Delay before the outcome webhook is sent. |
| `HOST` / `PORT` / `LOG_LEVEL` | `0.0.0.0` / `3000` / `info` |                                           |

## Testing

Vitest is configured once at the root (`vitest.config.ts`). It resolves `@payflow/*` imports to
TypeScript source, so tests never need a build. The suite has no external network
dependencies:

- The acquirer simulator runs in-process. Its webhooks reach the gateway through Fastify's
  `inject()`, so they go through the full HTTP pipeline without opening a socket.
- SQLite tests use `:memory:` databases.
- `test/setup/block-network.ts` replaces `fetch` and `net.Socket#connect`, so any accidental
  outbound call fails the test.
- Storage implementations share contract suites, so the in-memory and SQLite stores are held to
  the same behaviour.

To run everything in a single container with networking disabled:

```bash
npm run test:docker   # docker build --target test … && docker run --rm --network none payflow-test
```

The default Docker target is a slim runtime image (`docker build -t payflow .`).

## Known limitations

- Saving a payment and posting to the ledger are not one transaction. Ledger postings use
  deterministic ids (`capture:<paymentId>`, `refund:<refundId>`), so replaying an operation is
  safe.
- Refunds are recorded locally. The simulator has no refund API.
- If the process crashes between persisting a `processing` payment and calling the acquirer,
  the payment stays `processing`. A reconciliation job would be needed to resolve it.
- Idempotency records are never expired.
