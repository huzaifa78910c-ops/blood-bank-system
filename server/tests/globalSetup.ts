/**
 * Runs once around the whole test suite.
 *
 * The tests never use the real database. Before they start, a temporary empty
 * database (<DB_NAME>_tmp_test, normally bbms_tmp_test) is created, given the 11 tables and
 * seeded; when they finish it is deleted again. The real database (bbms) is not
 * opened, emptied or changed at any point.
 */
import knexFactory from 'knex';

export default async function setup() {
  process.env.NODE_ENV = 'test';
  const { buildKnexConfig } = await import('../src/db/knex.js');
  const { createSchema } = await import('../src/db/schema.js');
  const { seedReferenceData } = await import('../src/db/seed.js');
  const { env, TEST_DATABASE } = await import('../src/config/env.js');
  const { createScratchDatabase, dropScratchDatabase } = await import('../src/lib/scratchDb.js');

  // Belt and braces: the test database must never be the real one.
  if (TEST_DATABASE === env.DB_NAME) throw new Error('The test database must not be the real database.');

  await createScratchDatabase(TEST_DATABASE);
  const knex = knexFactory(buildKnexConfig(TEST_DATABASE));
  try {
    await createSchema(knex);
    await seedReferenceData(knex);
  } finally {
    await knex.destroy();
  }
  // The shared pool opened by importing knex.ts is not used here.
  const { db } = await import('../src/db/knex.js');
  await db.destroy();

  // Teardown: delete the temporary test database when the run ends.
  return async () => {
    await dropScratchDatabase(TEST_DATABASE);
  };
}
