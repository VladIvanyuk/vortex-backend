import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { databaseUrl } from './src/config/env.validation';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Client generation during npm install does not require credentials.
  datasource: process.env.POSTGRES_PASSWORD
    ? { url: databaseUrl(process.env) }
    : undefined,
});
