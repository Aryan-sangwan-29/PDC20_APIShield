import "dotenv/config";

export const env = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || "pdc20_dev_secret_change_in_prod",
  databaseUrl: (process.env.DATABASE_URL || "").trim(),
  redisUrl: (process.env.REDIS_URL || "").trim(),
  nodeEnv: process.env.NODE_ENV || "development",
};
