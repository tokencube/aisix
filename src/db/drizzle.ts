import { drizzle } from 'drizzle-orm/node-postgres';
import { pgPool } from './pool.js';
import * as schema from './schema.js';

export const db = drizzle({ client: pgPool, schema });
