# API guide

One GraphQL endpoint: `POST /graphql`. The schema is [`libs/graphql-schema/schema.graphql`](../../libs/graphql-schema/schema.graphql),
generated from the resolvers. Types and arguments carry descriptions, and introspection is on outside production.

## Calling it

```
Authorization: Bearer <access token>
X-VetOS-Clinic-Id: <clinic id>     only for group admins and staff of several clinics
X-Request-Id: <your id>            optional, echoed back and logged
```

The browser apps never do this directly; see [ADR 0006](../adr/0006-bff-cookies.md).

## Errors

| `extensions.code`  | Meaning                                                        |
| ------------------ | -------------------------------------------------------------- |
| `UNAUTHENTICATED`  | No valid session                                               |
| `FORBIDDEN`        | Signed in, but not allowed, or no clinic chosen                |
| `NOT_FOUND`        | Missing, or in another clinic                                  |
| `VALIDATION_ERROR` | See `extensions.validationErrors[]`, each `{ field, message }` |
| `INTERNAL_ERROR`   | Ours. Quote the request id                                     |

Messages are written to be shown to people. Field names match the input, with dots for nesting.

## Lists

Relay connections: `first`/`after` or `last`/`before`, at most 100. Cursors are opaque.

```graphql
query {
  patients(search: "bis", pagination: { first: 25 }) {
    totalCount
    edges {
      cursor
      node {
        id
        name
        owner {
          fullName
        }
      }
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}
```

## Dates and money

Instants are ISO 8601 with an offset. Calendar days are `YYYY-MM-DD` in the clinic's timezone. Money is integer cents; tax
rates are basis points.

## Repeating a request safely

`recordPayment` needs an `idempotencyKey`; the same key records one payment. `generateInvoice` returns the existing invoice.

## Other endpoints

| Endpoint                  | Purpose                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------- |
| `GET /health`             | Status of the database, Redis and identity provider, with version and deployment time |
| `GET /health/ready`       | Whether this instance can serve traffic                                               |
| `POST /webhooks/payments` | Signed payment events                                                                 |
| `PUT`, `GET /files`       | Signed local storage links. Azure Blob Storage replaces these in production           |

## Changing the schema

1. Add fields as nullable.
2. Mark old ones `@deprecated(reason: "Use … instead. Removed after 2 releases.")`.
3. Remove them after two releases. CI compares the schema with the base branch and fails on a breaking change.
