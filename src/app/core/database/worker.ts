import {serveSqlite} from "@welshman/store/sqlite-serve"
import type {SqliteDatabase} from "@welshman/store"
import {migrateLegacy} from "@app/core/database/legacy"

/** Upgrades a database written before welshman kept retention and plugin items, as the worker opens it. */
export const extend = (db: SqliteDatabase) => {
  // The engine records retention as it stores an event, so the triggers flotilla filled it with go
  db.exec(`
    DROP TRIGGER IF EXISTS retention_events_insert;
    DROP TRIGGER IF EXISTS retention_events_delete;
  `)

  migrateLegacy(db)

  return {}
}

serveSqlite(extend)
