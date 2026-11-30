# 0013. Code-first GraphQL, keyset pagination, deny by default

**Status:** accepted

## Decision

- A resolver with no access decorator is unreachable for everyone.
- Sensitive fields resolve to null without the permission, instead of failing the whole query.
- Lists are Relay connections over keyset cursors, so deep pages cost the same as the first.
- DataLoaders are created per operation. A test asserts that listing 50 appointments runs exactly as many queries as 2.
- Depth is limited to 10 and size to 400 fields. Introspection is off in production.
- A record in another clinic is reported as not found, so ids cannot be probed.

## Consequences

`DateTime` fields are ISO instants. Calendar days are plain `YYYY-MM-DD` strings in the clinic's timezone.
