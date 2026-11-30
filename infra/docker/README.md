# Docker

| File                 | What it is                                                                  |
| -------------------- | --------------------------------------------------------------------------- |
| `docker-compose.yml` | PostgreSQL 16 and Redis 7 for local work. ClamAV is in the `scan` profile.  |
| `api.Dockerfile`     | One image for the API, the worker and migrations. Runs as a non-root user.  |
| `next.Dockerfile`    | Both Next.js apps. Pass `--build-arg APP=web` or `APP=portal`.              |
| `dev-idp/`           | A small OIDC provider for local sign-in. It refuses to start in production. |

```sh
docker compose -f infra/docker/docker-compose.yml up -d
docker build -f infra/docker/api.Dockerfile -t vetos-api .
docker build -f infra/docker/next.Dockerfile --build-arg APP=web -t vetos-web .
docker run --env-file .env.local vetos-api node apps/api/dist/cli.js migrate
```
