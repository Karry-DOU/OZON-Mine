import { Miniflare } from "miniflare";
import { localD1Id } from "./local-d1.mjs";

const mf = new Miniflare({
  host: "127.0.0.1",
  script: "export default {fetch(){return new Response(null)}}",
  modules: true,
  d1Persist: process.argv[2],
  d1Databases: { DB: localD1Id },
});
try {
  const db = await mf.getD1Database("DB");
  await db.prepare("SELECT 1").first();
} finally {
  await mf.dispose();
}
