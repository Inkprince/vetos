# 0011. Ports and adapters, with safe local defaults

**Status:** accepted

## Decision

Email, SMS, storage, scanning, payments, CRM and identity provisioning are interfaces. `infrastructure.module.ts` is the
one file that picks implementations. Outbound HTTP goes through a client with a host allowlist, a timeout and a circuit
breaker (five failures, sixty seconds, one probe). A 4xx does not count as an outage.

Configuration is validated at boot and lists every problem at once. In production it rejects each development adapter.

## Consequences

Local work needs no accounts. The real adapters are tested against mocked HTTP, not against the live services.
