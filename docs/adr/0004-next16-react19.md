# 0004. Next.js 16 and React 19 instead of React 18

**Status:** accepted. Differs from the PRD.

## Context

The PRD lists "Next.js 14+ (App Router), React 18" and, under A06, says outdated or vulnerable dependencies must block
a merge. App Router has needed React 19 since Next.js 15, so React 18 means Next.js 14, which is past end of life.

## Decision

Next.js 16 with React 19. "14+" allows it, and the security rule requires a supported version.

## Consequences

Route protection lives in `proxy.ts`, which replaced `middleware.ts` and runs on Node. Refs are ordinary props.
