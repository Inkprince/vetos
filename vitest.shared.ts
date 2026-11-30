import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Optional, gitignored: TEST_ADMIN_DATABASE_URL and TEST_REDIS_URL for non-default local ports.
const testEnv = r('./.env.test.local');
if (existsSync(testEnv)) process.loadEnvFile(testEnv);

/** Mirrors `paths` in tsconfig.base.json. Longest specifier first, so subpaths win. */
export const alias = [
  { find: /^@vetos\/utils\/server$/, replacement: r('./libs/utils/src/server/index.ts') },
  { find: /^@vetos\/utils$/, replacement: r('./libs/utils/src/index.ts') },
  { find: /^@vetos\/validators$/, replacement: r('./libs/validators/src/index.ts') },
  { find: /^@vetos\/db\/testing$/, replacement: r('./libs/db/src/testing/index.ts') },
  { find: /^@vetos\/db$/, replacement: r('./libs/db/src/index.ts') },
  { find: /^@vetos\/auth\/nest$/, replacement: r('./libs/auth/src/nest/index.ts') },
  { find: /^@vetos\/auth\/next$/, replacement: r('./libs/auth/src/next/index.ts') },
  { find: /^@vetos\/auth\/react$/, replacement: r('./libs/auth/src/react/index.ts') },
  { find: /^@vetos\/auth$/, replacement: r('./libs/auth/src/index.ts') },
  { find: /^@vetos\/jobs$/, replacement: r('./libs/jobs/src/index.ts') },
  {
    find: /^@vetos\/graphql-schema\/testing$/,
    replacement: r('./libs/graphql-schema/src/testing/index.ts'),
  },
  {
    find: /^@vetos\/graphql-schema\/react$/,
    replacement: r('./libs/graphql-schema/src/react/index.ts'),
  },
  { find: /^@vetos\/graphql-schema$/, replacement: r('./libs/graphql-schema/src/index.ts') },
  { find: /^@vetos\/ui$/, replacement: r('./libs/ui/src/index.ts') },
];
