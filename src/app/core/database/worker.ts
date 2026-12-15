import {serveSqlite} from "@welshman/store/sqlite-serve"
import type {SqliteDatabase} from "@welshman/store"
import {plugins} from "@app/core/database/plugins"

/** The tables and methods flotilla keeps beside the engine's, served by the same worker. */
export const extend = (db: SqliteDatabase) => {
  // The engine records retention as it stores an event, so the triggers flotilla filled it with go
  db.exec(`
    DROP TRIGGER IF EXISTS retention_events_insert;
    DROP TRIGGER IF EXISTS retention_events_delete;
  `)

  return plugins(db)
}

serveSqlite(extend)
