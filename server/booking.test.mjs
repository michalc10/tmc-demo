import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { availability, localTime } from "../src/booking/model.ts";
import { openSchedule } from "./store.mjs";

const day = "2026-12-07";
const now = localTime(day, 8);
const atNine = localTime(day, 9);
const choice = (specialistId, start, serviceId = "badanie", roomId) => ({ specialistId, start, serviceId, roomId });
const create = (details) => ({ kind: "create", key: randomUUID(), choice: details });

if (!isMainThread) {
  const schedule = openSchedule(workerData.path);
  parentPort.postMessage("ready");
  parentPort.once("message", () => {
    try {
      schedule.mutate(create(choice(workerData.specialist, atNine)), now);
      parentPort.postMessage("confirmed");
    } catch (error) {
      parentPort.postMessage(error.code);
    } finally {
      schedule.close();
    }
  });
} else {
  test("gabinet specjalny i lekarz są wyłączeni do końca wizyty, pozostałe zasoby działają", () => {
    const schedule = openSchedule(":memory:");
    try {
      const first = schedule.mutate(create(choice("anna", atNine)), now);
      assert.equal(first.roomId, "a");
      assert.throws(() => schedule.mutate(create(choice("jan", atNine)), now), { code: "SLOT_UNAVAILABLE" });
      assert.throws(() => schedule.mutate(create(choice("anna", atNine, "dobor")), now), { code: "SLOT_UNAVAILABLE" });
      assert.equal(schedule.mutate(create(choice("jan", atNine, "dobor")), now).roomId, "b");
      assert.equal(schedule.mutate(create(choice("anna", first.end)), now).start, first.end);
      assert.throws(() => schedule.mutate(create(choice("jan", localTime(day, 15) - 30 * 60_000, "dobor")), now), { code: "SLOT_UNAVAILABLE" });
    } finally {
      schedule.close();
    }
  });

  test("nieudane przełożenie zachowuje wizytę, poprawne odwołanie zwalnia termin, a ponowienie zwraca ten sam wynik", () => {
    const schedule = openSchedule(":memory:");
    try {
      const command = create(choice("anna", atNine));
      const first = schedule.mutate(command, now);
      assert.deepEqual(schedule.mutate(command, now + 86_400_000), first);
      assert.throws(() => schedule.mutate({ ...command, choice: choice("jan", atNine) }, now), { code: "IDEMPOTENCY_CONFLICT" });
      const second = schedule.mutate(create(choice("jan", first.end)), now);
      const move = { kind: "move", id: first.id, version: 1, key: randomUUID(), choice: choice("anna", second.start) };
      assert.throws(() => schedule.mutate(move, now), { code: "SLOT_UNAVAILABLE" });
      assert.equal(schedule.list().find((item) => item.id === first.id).start, atNine);
      schedule.mutate({ kind: "cancel", id: second.id, version: 1, key: randomUUID() }, now);
      assert.equal(schedule.mutate(move, now).version, 2);
      assert.throws(() => schedule.mutate({ ...move, key: randomUUID() }, now), { code: "STALE_VERSION" });
    } finally {
      schedule.close();
    }
  });

  test("dwa równoległe połączenia przydzielają jedyny gabinet dokładnie jednej osobie", async () => {
    const directory = mkdtempSync(join(tmpdir(), "tmc-booking-"));
    const path = join(directory, "test.sqlite");
    openSchedule(path).close();
    const workers = ["anna", "jan"].map((specialist) => new Worker(new URL(import.meta.url), { workerData: { path, specialist } }));
    try {
      const results = workers.map((worker) => new Promise((resolve, reject) => {
        worker.on("error", reject);
        worker.on("message", (result) => {
          if (result === "ready") return;
          resolve(result);
        });
      }));
      // The first message from each worker confirms that both have opened the database.
      await Promise.all(workers.map((worker) => new Promise((resolve, reject) => {
        worker.once("error", reject);
        worker.once("message", resolve);
      })));
      workers.forEach((worker) => worker.postMessage("start"));
      assert.deepEqual((await Promise.all(results)).sort(), ["SLOT_UNAVAILABLE", "confirmed"]);
      const schedule = openSchedule(path);
      assert.equal(schedule.list().length, 1);
      schedule.close();
    } finally {
      await Promise.all(workers.map((worker) => worker.terminate()));
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("siatka respektuje strefę Warszawy, specjalistę i duplikaty pokoi", () => {
    assert.equal(new Date(localTime("2026-07-06", 8)).toISOString(), "2026-07-06T06:00:00.000Z");
    assert.equal(new Date(now).toISOString(), "2026-12-07T07:00:00.000Z");
    const slots = availability({ serviceId: "dobor", specialistId: "anna", day }, [], now);
    assert.equal(slots.length, 13);
    assert.ok(slots.every((slot) => slot.specialistId === "anna" && slot.end - slot.start === 60 * 60_000));
    assert.deepEqual(availability({ serviceId: "dobor", day: "2026-02-31" }, [], now), []);
  });
}
