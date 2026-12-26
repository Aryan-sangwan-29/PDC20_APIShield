import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import { env } from "../config/env.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let pool = null;
let schemaInitialized = false;

export function getPool() {
  if (!env.databaseUrl) return null;
  if (!pool) {
    const needsSsl =
      env.databaseUrl.includes("neon.tech") ||
      env.databaseUrl.includes("sslmode=require") ||
      env.nodeEnv === "production";

    pool = new pg.Pool({
      connectionString: env.databaseUrl,
      ssl: needsSsl ? { rejectUnauthorized: false } : false,
    });
  }
  return pool;
}

export async function initDb() {
  const p = getPool();
  if (!p) return false;
  if (schemaInitialized) return true;
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await p.query(sql);
  schemaInitialized = true;
  return true;
}
