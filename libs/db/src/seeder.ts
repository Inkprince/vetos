import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { FieldCipher } from '@vetos/utils/server';
import pg from 'pg';

export const SEED_DIR = path.resolve(import.meta.dirname, '../seed');

const literal = (v: string) => `'${v.replaceAll("'", "''")}'`;

/**
 * Seed files are plain SQL with two macros, because PII columns hold application-level ciphertext:
 * {{enc:text}} becomes an encrypted literal and {{hash:text}} its blind index.
 */
export function expandMacros(sql: string, cipher: FieldCipher): string {
  return sql.replace(/\{\{(enc|hash):((?:(?!\}\}).)+)\}\}/gs, (_, kind: string, text: string) =>
    literal(kind === 'enc' ? cipher.encrypt(text) : cipher.blindIndex(text)),
  );
}

export async function seed(url: string, encryptionKey: string, dir = SEED_DIR): Promise<string[]> {
  const cipher = new FieldCipher(encryptionKey);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE vetos_privileged');
    for (const file of files) {
      await client.query(expandMacros(await readFile(path.join(dir, file), 'utf8'), cipher));
    }
    await client.query('COMMIT');
    return files;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}
