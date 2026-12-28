import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/// The parts of Cloudflare's D1 that we use.
export function database() {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  return {
    raw: db,
    prepare: (sql) => ({ bind: (...values) => ({ sql, values }) }),
    async batch(list) {
      db.exec("BEGIN");
      try {
        const all = list.map(({ sql, values }) => ({ results: db.prepare(sql).all(Object.fromEntries(values.map((v, i) => [`?${i + 1}`, v]))) }));
        db.exec("COMMIT");
        return all;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
