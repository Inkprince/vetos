# Auth0 set-up

1. Create an API with identifier `https://api.vetos.example`, RS256, access token lifetime 900 seconds, offline access on.
2. Create two Regular Web Applications, clinic and portal. Callback `https://<host>/api/auth/callback`, logout URL `https://<host>`.
   Turn on refresh token rotation, absolute lifetime 7 days, reuse leeway 10 seconds.
3. Require MFA for the clinic application. Offer passwordless email and social login on the portal.
4. Add [`claims-action.js`](claims-action.js) to the Login flow.
5. Create a Machine to Machine application with `create:users` and `update:users` for invitations, and put its id and secret in
   `external_secrets`.

Invitations set `app_metadata` (`role`, `tenant_id`, `org_id`). VetOS links the account to the invited person by verified email on
first sign-in.
