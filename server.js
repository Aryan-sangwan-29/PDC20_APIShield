import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import { initDb } from "./db/pool.js";
import authRoutes from "./routes/auth.js";
import apiRoutes from "./routes/apis.js";
import gatewayRoutes from "./routes/gateway.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "PDC20_APIShield", dbConfigured: Boolean(env.databaseUrl) });
});

app.use("/api/auth", authRoutes);
app.use("/api/apis", apiRoutes);
app.use("/gateway", gatewayRoutes);

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  initDb()
    .then(() => {
      app.listen(env.port, () => {
        console.log(`PDC20_APIShield running on http://localhost:${env.port}`);
      });
    })
    .catch((err) => {
      console.error("Startup DB warning:", err.message);
      app.listen(env.port, () => {
        console.log(`PDC20_APIShield running (DB pending) on http://localhost:${env.port}`);
      });
    });
}

export { initDb };
export default app;
