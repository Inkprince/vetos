# 0019. A public demonstration on free hosting

**Status:** accepted

## Context

A portfolio needs a live site. Azure costs money, and Vercel's free plan runs the two Next.js apps but not a server with a job worker.

## Decision

- The apps run on Vercel, the API with its worker on Render, the database on Neon, Redis on Render.
- `DEMO_MODE=true` is the one switch. It allows the development adapters in production and **forbids** the real ones, because visitors
  can sign in as anyone and must not be able to email, text or charge a real person.
- The API serves the development sign-in at `/idp`, for its own two sites only.
- The API rebuilds its database before it listens, at every start and at least daily. Render's free plan sleeps when idle, so each wake
  gives a fresh day of appointments. Uploaded files sit on the host's temporary disk and vanish at the same time.
- Wiping is only possible when every database URL names a database ending in `_demo`.
- Both apps show that the data is made up, ask people not to enter real details, stay out of search engines, and say so while the API
  wakes up.

## Consequences

- The first visit after a quiet spell waits about a minute.
- Reminders do not run while the API sleeps.
- People are signed out at a reset.
- One visitor sees what another typed until the next reset.
