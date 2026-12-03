import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { applyBlock, applyCommand, BookingError } from "../src/booking/model.ts";

export function openSchedule(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 1500;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY, specialistId TEXT NOT NULL, roomId TEXT NOT NULL,
      serviceId TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL CHECK (end > start),
      version INTEGER NOT NULL CHECK (version > 0),
      status TEXT NOT NULL CHECK (status IN ('confirmed', 'cancelled'))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS appointments_active_start ON appointments(start) WHERE status = 'confirmed';
    CREATE TABLE IF NOT EXISTS booking_requests (
      key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, response TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS resource_blocks (
      id TEXT PRIMARY KEY, resource TEXT NOT NULL CHECK (resource IN ('specialistId', 'roomId')),
      resourceId TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL CHECK (end > start)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS resource_blocks_lookup ON resource_blocks(resource, resourceId, start);
  `);
  const conflict = `
    WHEN NEW.status = 'confirmed' AND EXISTS (
      SELECT 1 FROM appointments
      WHERE status = 'confirmed' AND id != NEW.id AND start < NEW.end AND NEW.start < end
        AND (specialistId = NEW.specialistId OR roomId = NEW.roomId)
    )
    BEGIN SELECT RAISE(ABORT, 'SLOT_UNAVAILABLE'); END;
  `;
  db.exec(`CREATE TRIGGER IF NOT EXISTS prevent_insert_overlap BEFORE INSERT ON appointments ${conflict}`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS prevent_update_overlap BEFORE UPDATE ON appointments ${conflict}`);
  const list = db.prepare("SELECT * FROM appointments ORDER BY start, id");
  const listBlocks = db.prepare("SELECT * FROM resource_blocks ORDER BY start, id");
  const insertBlock = db.prepare("INSERT INTO resource_blocks VALUES (:id, :resource, :resourceId, :start, :end)");
  const deleteBlock = db.prepare("DELETE FROM resource_blocks WHERE id = ?");
  const save = db.prepare(`
    INSERT INTO appointments VALUES (:id, :specialistId, :roomId, :serviceId, :start, :end, :version, :status)
    ON CONFLICT(id) DO UPDATE SET specialistId=excluded.specialistId, roomId=excluded.roomId,
      start=excluded.start, end=excluded.end, version=excluded.version, status=excluded.status
  `);
  const findRequest = db.prepare("SELECT fingerprint, response FROM booking_requests WHERE key = ?");
  const saveRequest = db.prepare("INSERT INTO booking_requests VALUES (?, ?, ?)");
  const snapshot = () => ({ visits: list.all(), blocks: listBlocks.all() });
  return {
    list: () => list.all(),
    calendar() {
      db.exec("BEGIN");
      try {
        return snapshot();
      } finally {
        db.exec("COMMIT");
      }
    },
    close: () => db.close(),
    mutate(command, now = Date.now()) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const fingerprint = JSON.stringify(command);
        const recorded = findRequest.get(command.key);
        if (recorded && recorded.fingerprint !== fingerprint) {
          throw new BookingError("IDEMPOTENCY_CONFLICT", "To żądanie zostało użyte do innej operacji.", 409);
        }
        if (recorded) {
          db.exec("COMMIT");
          return JSON.parse(recorded.response);
        }
        const current = snapshot();
        let result;
        if (command.kind === "block" || command.kind === "unblock") {
          result = applyBlock(command, current, now, randomUUID);
          if (command.kind === "block") insertBlock.run(result);
          else deleteBlock.run(result.id);
        } else {
          result = applyCommand(command, current.visits, now, randomUUID, current.blocks);
          save.run(result);
        }
        saveRequest.run(command.key, fingerprint, JSON.stringify(result));
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        if (error instanceof Error && error.message === "SLOT_UNAVAILABLE") {
          throw new BookingError("SLOT_UNAVAILABLE", "Ten termin jest już niedostępny. Wybierz inny.", 409);
        }
        throw error;
      }
    },
  };
}
