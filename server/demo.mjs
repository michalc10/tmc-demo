import { createServer } from "node:http";
import { openSchedule } from "./store.mjs";
import { availability, BookingError, rooms, specialists, visitServices } from "../src/booking/model.ts";

const port = 4174;
const loopback = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
const schedule = openSchedule(process.env.TMC_DEMO_DATABASE ?? ".tmc-booking-demo.sqlite");

function respond(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  }).end(JSON.stringify(data));
}

async function parseCommand(request) {
  const invalid = () => new BookingError("INVALID_INPUT", "Sprawdź dane rezerwacji.", 422);
  if (!/^application\/json(?:;|$)/i.test(request.headers["content-type"] ?? "")) throw invalid();
  let data = "";
  for await (const chunk of request) {
    data += chunk;
    if (Buffer.byteLength(data) > 2048) throw invalid();
  }
  let input;
  try { input = JSON.parse(data); } catch { throw invalid(); }
  if (!input || typeof input.key !== "string" || !/^[\da-f-]{36}$/.test(input.key)) throw invalid();
  const { kind, key } = input;
  if (kind === "unblock" && typeof input.id === "string" && /^[\da-f-]{36}$/.test(input.id)) {
    return { kind, key, id: input.id };
  }
  if (kind === "block") {
    const block = input.block;
    if (!block || (block.resource !== "roomId" && block.resource !== "specialistId")
      || typeof block.resourceId !== "string" || !Number.isSafeInteger(block.start) || !Number.isSafeInteger(block.end)) throw invalid();
    const { resource, resourceId, start, end } = block;
    return { kind, key, block: { resource, resourceId, start, end } };
  }
  if (kind !== "create" && kind !== "move" && kind !== "cancel") throw invalid();
  const edit = kind === "create" ? {} : { id: input.id, version: input.version };
  if (kind !== "create" && (typeof edit.id !== "string" || edit.id.length > 36
    || !Number.isSafeInteger(edit.version) || edit.version < 1)) throw invalid();
  if (kind === "cancel") return { kind, key, ...edit };
  const choice = input.choice;
  if (!choice || !visitServices.some((item) => item.id === choice.serviceId)
    || !specialists.some((person) => person.id === choice.specialistId)
    || !Number.isSafeInteger(choice.start) || Math.abs(choice.start) > 8.64e15
    || (choice.roomId !== undefined && !rooms.some((room) => room.id === choice.roomId))) throw invalid();
  const { serviceId, specialistId, start, roomId } = choice;
  return { kind, key, ...edit, choice: { serviceId, specialistId, start, roomId } };
}

createServer(async (request, response) => {
  if (!loopback.test(request.headers.host ?? "") || (request.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(request.headers.origin))) {
    return respond(response, 403, { code: "LOCAL_ONLY", message: "Interfejs działa wyłącznie lokalnie." });
  }
  try {
    const url = new URL(request.url, "http://127.0.0.1");
    if (request.method === "GET" && url.pathname === "/api/calendar") return respond(response, 200, schedule.calendar());
    if (request.method === "GET" && url.pathname === "/api/availability") {
      const options = Object.fromEntries(url.searchParams);
      const { visits, blocks } = schedule.calendar();
      return respond(response, 200, availability(options, visits.filter((visit) => visit.id !== options.excludeId), Date.now(), blocks));
    }
    if (request.method === "POST" && ["/api/appointments", "/api/blocks"].includes(url.pathname)) {
      const command = await parseCommand(request);
      if ((url.pathname === "/api/blocks") !== (command.kind === "block" || command.kind === "unblock")) {
        return respond(response, 422, { code: "INVALID_INPUT", message: "Nieprawidłowa operacja dla wybranego zasobu." });
      }
      return respond(response, 200, schedule.mutate(command));
    }
    return respond(response, 404, { code: "NOT_FOUND", message: "Nie znaleziono zasobu." });
  } catch (error) {
    if (error instanceof BookingError) return respond(response, error.status, { code: error.code, message: error.message });
    console.error("Błąd demonstracyjnego API:", error instanceof Error ? error.code ?? error.name : "UNKNOWN");
    return respond(response, 503, { code: "UNAVAILABLE", message: "Kalendarz chwilowo niedostępny. Spróbuj ponownie." });
  }
}).listen(port, "127.0.0.1", () => console.log(`Kalendarz demonstracyjny: http://127.0.0.1:${port}/api/calendar`));
