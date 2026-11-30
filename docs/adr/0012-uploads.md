# 0012. Uploads go to quarantine first

**Status:** accepted

## Decision

The browser uploads straight to a private quarantine container with a ten-minute signed URL. A job scans the file, checks
that its leading bytes match its declared type, and moves it to the clean container. Only clean files get download links,
which last five minutes and force a download. Storage keys are random.

## Consequences

A file is available a few seconds after upload. Anything left in quarantine expires after two days.
