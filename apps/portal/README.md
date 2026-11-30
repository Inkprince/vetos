# portal

The pet owner portal. Next.js App Router, port 3001.

Public pages (`/`, `/c/<clinic>`) are server-rendered with metadata and a sitemap. Everything under `(account)` needs a pet owner session
and is kept out of search engines. `/pay/test` stands in for Stripe in development and does not exist otherwise.

`npx nx test portal`
