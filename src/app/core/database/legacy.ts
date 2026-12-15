import {transaction} from "@welshman/store"
import type {SqliteDatabase} from "@welshman/store"

// Plugin rows lived in flotilla's own table before welshman kept them in kv, with the same names and shapes
export const migrateLegacy = (db: SqliteDatabase) => {
  const tables = db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'plugin'")

  if (tables.length > 0) {
    transaction(db, () => {
      db.run(
        `INSERT OR IGNORE INTO kv (key, value)
         SELECT 'plugin:' || name || ':' || key, value FROM plugin`,
      )
      db.run("DROP TABLE plugin")
    })
  }
}
