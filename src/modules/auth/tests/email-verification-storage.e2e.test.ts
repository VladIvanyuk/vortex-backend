import 'dotenv/config';
import { randomBytes, randomInt } from 'node:crypto';
import { Client } from 'pg';
import { databaseUrl } from '../../../config/env.validation';

describe('EmailVerificationToken (PostgreSQL)', () => {
  const db = new Client({
    connectionString: databaseUrl(process.env),
    connectionTimeoutMillis: 3000,
  });
  const expiresAt = new Date('2030-01-02T03:04:05.678Z');
  const hash = () => randomBytes(32).toString('hex');
  let userId: number;

  async function createUser() {
    // Explicit negative IDs leave the development user sequence untouched.
    const id = -randomInt(1, 2147483647);
    await db.query(
      `INSERT INTO "User" (id, email, nickname, "passwordHash", "updatedAt")
       VALUES ($1, $2, $3, 'test-only', NOW())`,
      [id, `verify${id}@example.invalid`, `verify${id}`],
    );
    return id;
  }

  function insertToken(id: number, tokenHash: string) {
    return db.query(
      `INSERT INTO "EmailVerificationToken" ("userId", "tokenHash", "expiresAt")
       VALUES ($1, $2, $3)`,
      [id, tokenHash, expiresAt.toISOString()],
    );
  }

  beforeAll(async () => {
    await db.connect();
  });

  beforeEach(async () => {
    await db.query('BEGIN');
    await db.query("SET LOCAL TIME ZONE 'UTC'");
    userId = await createUser();
  });

  afterEach(async () => {
    await db.query('ROLLBACK');
  });

  afterAll(async () => {
    await db.end();
  });

  it('stores only the owner, digest and timestamps', async () => {
    const tokenHash = hash();
    await insertToken(userId, tokenHash);
    const result = await db.query(
      `SELECT "userId", "tokenHash", "createdAt" IS NOT NULL AS stamped,
              "expiresAt" = $2 AS exact,
              ARRAY(SELECT jsonb_object_keys(to_jsonb(t)) ORDER BY 1) AS fields
       FROM "EmailVerificationToken" t WHERE "tokenHash" = $1`,
      [tokenHash, expiresAt.toISOString()],
    );

    expect(result.rows).toEqual([
      {
        userId,
        tokenHash,
        stamped: true,
        exact: true,
        fields: ['createdAt', 'expiresAt', 'tokenHash', 'userId'],
      },
    ]);
  });

  it('rejects a second token for the same user', async () => {
    await insertToken(userId, hash());
    await expect(insertToken(userId, hash())).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('rejects the same hash for another user', async () => {
    const otherId = await createUser();
    const tokenHash = hash();
    await insertToken(userId, tokenHash);
    await expect(insertToken(otherId, tokenHash)).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('rejects a token without an existing owner', async () => {
    await db.query('DELETE FROM "User" WHERE id = $1', [userId]);
    await expect(insertToken(userId, hash())).rejects.toMatchObject({
      code: '23503',
    });
  });

  it('removes the token when its owner is deleted', async () => {
    await insertToken(userId, hash());
    await db.query('DELETE FROM "User" WHERE id = $1', [userId]);
    const result = await db.query(
      'SELECT 1 FROM "EmailVerificationToken" WHERE "userId" = $1',
      [userId],
    );
    expect(result.rows).toHaveLength(0);
  });
});
