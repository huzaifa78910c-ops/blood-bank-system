/**
 * The single database connection pool used by the whole API.
 * Knex is the data-access layer: a SQL query builder with migrations and
 * transactions (including SELECT ... FOR UPDATE row locks for stock).
 */
import knexFactory, { type Knex } from 'knex';
import type { ConnectionOptions } from 'mysql2';
import { env, isTest, TEST_DATABASE } from '../config/env.js';

// MySQL 8 uses caching_sha2_password; without TLS the driver must fetch the server's
// RSA key. By default that is only allowed when the database is on this same machine
// (loopback) or on a hosting platform's private network (*.internal, e.g. Railway's
// mysql.railway.internal), where no public network path exists for an attacker to swap the key.
const isLoopbackHost = ['127.0.0.1', 'localhost', '::1'].includes(env.DB_HOST);
const isPrivateNetworkHost = env.DB_HOST.endsWith('.internal');
const allowPublicKeyRetrieval = env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === '' ? isLoopbackHost || isPrivateNetworkHost : env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true';

/** Connection settings for a database; null connects to the MySQL server without choosing one. */
export function buildKnexConfig(database: string | null = isTest ? TEST_DATABASE : env.DB_NAME): Knex.Config {
  const connection: ConnectionOptions = {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    ...(database ? { database } : {}),
    charset: 'utf8mb4',
    timezone: 'Z',
    // DATE columns come back as 'YYYY-MM-DD' strings (no timezone shift); timestamps as Date.
    dateStrings: ['DATE'],
    supportBigNumbers: true,
    allowPublicKeyRetrieval,
  };
  return {
    client: 'mysql2',
    // Knex's own typings do not list every mysql2 option, so the checked object is cast here.
    connection: connection as Knex.MySql2ConnectionConfig,
    // 20 connections serve 100 concurrent users in the NFR-01 load test; MySQL allows 151 by default.
    pool: { min: 0, max: env.DB_POOL_MAX },
  };
}

export const db: Knex = knexFactory(buildKnexConfig());

/** Returns true when the database answers a trivial query. */
export async function pingDatabase(): Promise<boolean> {
  try {
    await db.raw('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
