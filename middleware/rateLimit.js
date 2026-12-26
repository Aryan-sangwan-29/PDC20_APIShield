import { createClient } from "redis";
import { env } from "../config/env.js";

const memBuckets = new Map();
let redisClient = null;
let redisReady = false;

async function ensureRedis() {
  if (!env.redisUrl || redisReady) return redisClient;
  try {
    redisClient = createClient({ url: env.redisUrl });
    redisClient.on("error", () => {});
    await redisClient.connect();
    redisReady = true;
  } catch {
    redisClient = null;
  }
  return redisClient;
}

export async function checkRateLimit(bucketKey, limitPerMinute) {
  const limit = Math.max(5, Number(limitPerMinute) || 120);
  const windowId = Math.floor(Date.now() / 60000);
  const client = await ensureRedis();

  if (client) {
    const key = `apishield:rl:${bucketKey}:${windowId}`;
    const count = await client.incr(key);
    if (count === 1) await client.expire(key, 75);
    return { allowed: count <= limit, remaining: Math.max(0, limit - count), limit };
  }

  const key = `${bucketKey}:${windowId}`;
  const count = (memBuckets.get(key) || 0) + 1;
  memBuckets.set(key, count);
  return { allowed: count <= limit, remaining: Math.max(0, limit - count), limit };
}
