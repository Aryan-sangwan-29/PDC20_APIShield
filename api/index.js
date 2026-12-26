import app, { initDb } from "../server.js";

let ready = false;
export default async function handler(req, res) {
  if (!ready && process.env.DATABASE_URL) {
    try {
      await initDb();
      ready = true;
    } catch (e) {
      console.error("DB init deferred:", e.message);
    }
  }
  return app(req, res);
}
