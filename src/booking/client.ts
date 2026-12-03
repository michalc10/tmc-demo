import { applyBlock, applyCommand, availability, BookingError } from "./model";
import type { Appointment, BlockCommand, BookingCommand, Calendar, ResourceBlock, Search, Slot } from "./model";

export const backedByServer = import.meta.env.MODE === "booking";
let demoAppointments: Appointment[] = [];
let demoBlocks: ResourceBlock[] = [];
const demoRequests = new Map<string, { fingerprint: string; result: Appointment }>();
const demoBlockRequests = new Map<string, { fingerprint: string; result: ResourceBlock }>();

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(import.meta.env.BASE_URL + "api/" + path, init);
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new BookingError(problem.code ?? "UNAVAILABLE", problem.message ?? "Kalendarz chwilowo niedostępny. Spróbuj ponownie.", response.status);
  }
  return response.json();
}

export async function getCalendar(): Promise<Calendar> {
  return backedByServer ? request("calendar") : { visits: demoAppointments, blocks: demoBlocks };
}

export async function searchSlots(query: Search, excludeId?: string): Promise<Slot[]> {
  if (backedByServer) {
    const params = new URLSearchParams({ serviceId: query.serviceId });
    if (query.day) params.set("day", query.day);
    if (query.specialistId) params.set("specialistId", query.specialistId);
    if (query.roomId) params.set("roomId", query.roomId);
    if (excludeId) params.set("excludeId", excludeId);
    return request("availability?" + params);
  }
  return availability(query, demoAppointments.filter((visit) => visit.id !== excludeId), Date.now(), demoBlocks);
}

export async function saveAppointment(command: BookingCommand): Promise<Appointment> {
  if (backedByServer) return request("appointments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  const fingerprint = JSON.stringify(command);
  const existing = demoRequests.get(command.key);
  if (existing) {
    if (fingerprint !== existing.fingerprint) throw new BookingError("IDEMPOTENCY_CONFLICT", "Powtórz wybór terminu.", 409);
    return existing.result;
  }
  const saved = applyCommand(command, demoAppointments, Date.now(), () => crypto.randomUUID(), demoBlocks);
  demoAppointments = [...demoAppointments.filter((visit) => visit.id !== saved.id), saved];
  demoRequests.set(command.key, { fingerprint, result: saved });
  return saved;
}

export async function saveBlock(command: BlockCommand): Promise<ResourceBlock> {
  if (backedByServer) return request("blocks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  const fingerprint = JSON.stringify(command);
  const existing = demoBlockRequests.get(command.key);
  if (existing) {
    if (fingerprint !== existing.fingerprint) throw new BookingError("IDEMPOTENCY_CONFLICT", "Powtórz wybór przedziału.", 409);
    return existing.result;
  }
  const saved = applyBlock(command, { visits: demoAppointments, blocks: demoBlocks }, Date.now(), () => crypto.randomUUID());
  demoBlocks = command.kind === "block" ? [...demoBlocks, saved] : demoBlocks.filter((block) => block.id !== saved.id);
  demoBlockRequests.set(command.key, { fingerprint, result: saved });
  return saved;
}
