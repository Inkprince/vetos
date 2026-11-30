/**
 * CI gate: fails when schema.graphql has a breaking change against a base file.
 * Usage: tsx schema-diff.ts <base.graphql> [head.graphql]
 */
import { readFile } from 'node:fs/promises';
import { CriticalityLevel, diff } from '@graphql-inspector/core';
import { buildSchema } from 'graphql';

const [basePath, headPath = 'libs/graphql-schema/schema.graphql'] = process.argv.slice(2);
if (!basePath) {
  console.error('Usage: schema-diff <base.graphql> [head.graphql]');
  process.exit(2);
}
const load = async (file: string) => buildSchema(await readFile(file, 'utf8'));
const changes = await diff(await load(basePath), await load(headPath));
const breaking = changes.filter((c) => c.criticality.level === CriticalityLevel.Breaking);

for (const change of changes)
  console.log(`${change.criticality.level.padEnd(13)} ${change.message}`);
console.log(`${changes.length} changes, ${breaking.length} breaking`);
if (breaking.length > 0) {
  console.error(
    'Breaking changes need a deprecation that has lasted two releases. See docs/api/README.md.',
  );
  process.exit(1);
}
