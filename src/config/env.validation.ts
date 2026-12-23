import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);
const database = z.object({
  POSTGRES_HOST: z.string().min(1).default('127.0.0.1'),
  POSTGRES_PORT: port.default(5432),
  POSTGRES_USER: z.string().min(1).default('vortex'),
  POSTGRES_DB: z.string().min(1).default('vortex'),
  POSTGRES_PASSWORD: z.string().min(1),
});

export function databaseUrl(env: NodeJS.ProcessEnv): string {
  const db = database.parse(env);
  const url = new URL('postgresql://localhost');
  url.hostname = db.POSTGRES_HOST;
  url.port = String(db.POSTGRES_PORT);
  url.username = db.POSTGRES_USER;
  url.password = db.POSTGRES_PASSWORD;
  url.pathname = encodeURIComponent(db.POSTGRES_DB);
  return url.href;
}

const app = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: port.default(3001),
  FRONTEND_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .transform((value) => new URL(value).origin)
    .default('http://localhost:3000'),
  SMTP_HOST: z.union([z.hostname(), z.ipv4(), z.ipv6()]).default('127.0.0.1'),
  SMTP_PORT: port.default(1025),
  SMTP_FROM: z.email().default('noreply@vortex.test'),
});

export function validateEnv(env: NodeJS.ProcessEnv) {
  return { ...app.parse(env), DATABASE_URL: databaseUrl(env) };
}

export type Environment = ReturnType<typeof validateEnv>;
