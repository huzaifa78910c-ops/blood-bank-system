/**
 * Database command line:
 *   npm run db:migrate   creates the 11 tables if the database is empty
 *   npm run db:seed      adds the reference data (settings, first admin)
 *   npm run db:demo      fills every table with realistic sample data
 */
import { db } from './knex.js';
import { createSchema, schemaExists, TABLES } from './schema.js';
import { seedReferenceData } from './seed.js';
import { DEMO_PASSWORD, seedDemoData } from './demo-data.js';

/** Creates the schema when it is missing. Returns true when it was created now. */
async function ensureSchema(): Promise<boolean> {
  if (await schemaExists(db)) return false;
  await createSchema(db);
  return true;
}

async function main() {
  const command = process.argv[2];
  switch (command) {
    case 'migrate': {
      const created = await ensureSchema();
      console.log(created ? `Created ${TABLES.length} tables: ${TABLES.join(', ')}.` : 'The tables already exist. Nothing to do.');
      break;
    }
    case 'seed': {
      await seedReferenceData(db);
      console.log('Reference data seeded (settings, minimum stock levels, first System Administrator).');
      break;
    }
    case 'demo': {
      await ensureSchema();
      await seedReferenceData(db);
      const result = await seedDemoData(db);
      if (result.skipped) {
        console.log('Demo data is already loaded (user bb.admin exists). Nothing was changed.');
        break;
      }
      console.log('Demo data loaded. Rows per table now:');
      for (const [table, n] of Object.entries(result.counts)) console.log(`  ${table.padEnd(20)} ${n}`);
      console.log(`\nEvery demo account uses the password ${DEMO_PASSWORD}`);
      console.log('  bb.admin (Blood Bank Admin), staff.bilal (Blood Bank Staff), hs.greencrescent (Hospital Staff),');
      console.log('  patient.zainab (Patient), donor.ali (Donor). The System Administrator is unchanged.');
      break;
    }
    default:
      console.error('Usage: tsx src/db/cli.ts <migrate|seed|demo>');
      process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
