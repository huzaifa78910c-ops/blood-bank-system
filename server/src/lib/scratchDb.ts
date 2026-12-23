/**
 * Temporary ("scratch") databases.
 *
 * The app keeps all its data in ONE database (DB_NAME, normally bbms). Jobs that
 * need an empty database for a few minutes (automated tests, the backup check,
 * the load test) create one named <DB_NAME>_tmp_<job>, use it, and delete it.
 * These helpers refuse any name that is not such a temporary name, so they can
 * never create over or delete the real database.
 */
import knexFactory from 'knex';
import { env } from '../config/env.js';
import { buildKnexConfig } from '../db/knex.js';

const PREFIX = `${env.DB_NAME}_tmp_`;

function assertScratch(name: string) {
  if (!name.startsWith(PREFIX) || name === env.DB_NAME || !/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error(`Refusing to touch "${name}": only temporary databases named ${PREFIX}... can be created or deleted.`);
  }
}

async function onServer<T>(fn: (k: ReturnType<typeof knexFactory>) => Promise<T>): Promise<T> {
  const k = knexFactory({ ...buildKnexConfig(null), pool: { min: 0, max: 1 } });
  try {
    return await fn(k);
  } finally {
    await k.destroy();
  }
}

/** Creates an empty temporary database (an old leftover with the same name is deleted first). */
export async function createScratchDatabase(name: string): Promise<void> {
  assertScratch(name);
  await onServer(async (k) => {
    await k.raw('DROP DATABASE IF EXISTS ??', [name]);
    await k.raw('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [name]);
  });
}

/** Deletes a temporary database. Does nothing when it is already gone. */
export async function dropScratchDatabase(name: string): Promise<void> {
  assertScratch(name);
  await onServer((k) => k.raw('DROP DATABASE IF EXISTS ??', [name]));
}
