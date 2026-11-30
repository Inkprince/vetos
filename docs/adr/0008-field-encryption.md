# 0008. Encrypted columns with a blind index

**Status:** accepted

## Decision

Email, phone, address, clinical notes, diagnoses, visit summaries and messages are AES-256-GCM encrypted by the
application. Email also has an HMAC blind index, so "find the owner with this address" and "this email is taken" work
without decrypting. Ciphertext starts with a version, so keys and algorithms can change.

Names, species, microchips and invoice amounts stay plain: they are searched and sorted.

## Consequences

- Notes cannot be searched in SQL.
- Losing the key loses the data. Terraform marks it `prevent_destroy`; back it up outside the subscription.
- Seed files use `{{enc:…}}` and `{{hash:…}}` macros.
