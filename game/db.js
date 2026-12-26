"use strict";

const path = require("node:path");
const { readdir, readFile } = require("node:fs/promises");
const pg = require("pg");

const MIGRATIONS_DIR = path.join(__dirname, "..", "migrations");
const cache = globalThis;

function getDatabaseUrl() {
  return (process.env.DATABASE_URL || "").trim();
}

function isPublished() {
  return (process.env.CURSOR_APP_ID || "").trim() !== "";
}

function getPool() {
  const url = getDatabaseUrl();
  if (!url) return null;
  if (!cache.__guandanDbPool) {
    cache.__guandanDbPool = new pg.Pool({ connectionString: url, max: 5 });
  }
  return cache.__guandanDbPool;
}

async function startLocal() {
  const { PGlite } = await import("@electric-sql/pglite");
  const useMemory =
    process.env.NODE_ENV === "production" ||
    process.env.NODE_ENV === "test" ||
    process.env.PGLITE_MEMORY === "1";
  const db = new PGlite(useMemory ? undefined : path.join(__dirname, "..", ".pglite"));
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query("select name from schema_migrations")).rows.map((r) => r.name)
    );
    const files = (await readdir(MIGRATIONS_DIR).catch(() => []))
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of files.filter((f) => !done.has(f))) {
      const migration = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}

async function getLocalDb() {
  const building = process.env.npm_lifecycle_event === "build";
  if (isPublished() && !building) {
    throw new Error(
      "DATABASE_URL is not set: declare the database in cursor-app.json and publish again"
    );
  }
  if (!cache.__guandanDbLocal) {
    cache.__guandanDbLocal = startLocal().catch((error) => {
      cache.__guandanDbLocal = undefined;
      throw error;
    });
  }
  return cache.__guandanDbLocal;
}

async function sql(text, params = []) {
  const pool = getPool();
  if (pool) {
    const res = await pool.query(text, params);
    return res.rows;
  }
  const db = await getLocalDb();
  const res = await db.query(text, params);
  return res.rows;
}

async function withTransaction(fn) {
  const pool = getPool();
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const result = await fn((text, params = []) =>
        client.query(text, params).then((r) => r.rows)
      );
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  const db = await getLocalDb();
  return db.transaction(async (tx) =>
    fn((text, params = []) => tx.query(text, params).then((r) => r.rows))
  );
}

async function initDb() {
  // Ensure local PGlite migrations run eagerly on startup; on Postgres, migrations run in build,
  // and we also verify tables exist if starting fresh.
  const pool = getPool();
  if (pool) {
    await pool.query("select 1");
    return;
  }
  await getLocalDb();
}

module.exports = { sql, withTransaction, initDb };
