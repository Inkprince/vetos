# web

The clinic app. Next.js App Router, port 3000.

- `src/proxy.ts`: sign-in, token refresh, route guards by role, CSP.
- `src/app/(clinic)`: pages, grouped as `(dashboard)`, `(patients)`, `(billing)` and `(settings)`. Pages are thin; screens are in
  `src/features`.
- The calendar uses a parallel route (`@panel`) for appointment details.
- `src/lib/server.ts`: server-side requests and prefetching.

Tests render whole screens with the real client and mock only the network (MSW): `npx nx test web`.
