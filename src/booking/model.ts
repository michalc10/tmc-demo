export const specialists = [
  { id: "anna", name: "Anna Nowak", starts: 9, ends: 16 },
  { id: "jan", name: "Jan Kowalski", starts: 8, ends: 15 },
  { id: "ewa", name: "Ewa Zielińska", starts: 10, ends: 16 },
] as const;

export const rooms = [
  { id: "b", name: "Gabinet B" },
  { id: "c", name: "Gabinet C" },
  { id: "a", name: "Gabinet A · badania" },
] as const;

export const visitServices = [
  { id: "badanie", name: "Badanie słuchu", minutes: 30, rooms: ["a"], specialists: ["anna", "jan", "ewa"] },
  { id: "dobor", name: "Dobór aparatu", minutes: 60, rooms: ["b", "c", "a"], specialists: ["anna", "jan", "ewa"] },
  { id: "kontrola", name: "Kontrola i regulacja", minutes: 30, rooms: ["b", "c", "a"], specialists: ["anna", "ewa"] },
] as const;

export type Slot = { specialistId: string; start: number; end: number };
export type Appointment = Slot & {
  id: string;
  roomId: string;
  serviceId: string;
  version: number;
  status: "confirmed" | "cancelled";
};
export type Search = { serviceId: string; specialistId?: string; day?: string; roomId?: string };
export type VisitChoice = { serviceId: string; specialistId: string; start: number; roomId?: string };
export type BookingCommand =
  | { kind: "create"; key: string; choice: VisitChoice }
  | { kind: "move"; key: string; id: string; version: number; choice: VisitChoice }
  | { kind: "cancel"; key: string; id: string; version: number };
export type ResourceBlock = {
  id: string;
  resource: "specialistId" | "roomId";
  resourceId: string;
  start: number;
  end: number;
};
export type BlockCommand =
  | { kind: "block"; key: string; block: Omit<ResourceBlock, "id"> }
  | { kind: "unblock"; key: string; id: string };
export type Calendar = { visits: Appointment[]; blocks: ResourceBlock[] };

export class BookingError extends Error {
  constructor(publicCode: string, message: string, httpStatus: number) {
    super(message);
    this.code = publicCode;
    this.status = httpStatus;
  }
  readonly code: string;
  readonly status: number;
}

const zone = "Europe/Warsaw";
const dateKey = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
const hourKey = new Intl.DateTimeFormat("pl-PL", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const fullDay = new Intl.DateTimeFormat("pl-PL", { timeZone: zone, weekday: "long", day: "numeric", month: "long" });
const halfHour = 30 * 60_000;

export function localDay(timestamp: number): string {
  return dateKey.format(timestamp);
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day + "T12:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
}

export function validDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day)
    && Number.isFinite(Date.parse(day + "T12:00:00Z")) && addDays(day, 0) === day;
}

// Clinic hours occur during the day, outside ambiguous or skipped clock changes in Warsaw.
export function localTime(day: string, hour: number): number {
  const utc = Date.parse(day + "T" + String(hour).padStart(2, "0") + ":00:00Z");
  const observed = Number(hourKey.format(utc).slice(0, 2));
  return utc - (observed - hour) * 3_600_000;
}

export function dayLabel(start: number): string {
  return fullDay.format(start);
}

export function timeLabel(slot: { start: number; end: number }): string {
  return hourKey.format(slot.start) + "–" + hourKey.format(slot.end);
}

export function specialistName(id: string): string {
  return specialists.find((person) => person.id === id)?.name ?? id;
}

type AssignedSlot = Slot & { roomId: string };

function findSlots(query: Search, appointments: Appointment[], now: number, blocks: ResourceBlock[]): AssignedSlot[] {
  const service = visitServices.find((item) => item.id === query.serviceId);
  const today = localDay(now);
  const last = addDays(today, 30);
  if (!service || (query.day && (!validDay(query.day) || query.day < today || query.day > last))) return [];
  const results: AssignedSlot[] = [];

  for (let day = query.day ?? today; day <= (query.day ?? last); day = addDays(day, 1)) {
    const weekday = new Date(day + "T12:00:00Z").getUTCDay();
    if (weekday === 0 || weekday === 6) continue;

    for (const specialist of specialists) {
      if (!(service.specialists as readonly string[]).includes(specialist.id)
        || (query.specialistId && query.specialistId !== specialist.id)) continue;

      for (let start = localTime(day, specialist.starts); start < localTime(day, specialist.ends); start += halfHour) {
        const end = start + service.minutes * 60_000;
        if (start < now || end > localTime(day, specialist.ends)) continue;
        const overlaps = appointments.filter((visit) => visit.status === "confirmed" && visit.start < end && start < visit.end);
        const blocked = blocks.filter((block) => block.start < end && start < block.end);
        if (overlaps.some((visit) => visit.specialistId === specialist.id)) continue;
        if (blocked.some((block) => block.resource === "specialistId" && block.resourceId === specialist.id)) continue;
        for (const roomId of service.rooms) {
          if ((!query.roomId || query.roomId === roomId) && !overlaps.some((visit) => visit.roomId === roomId)
            && !blocked.some((block) => block.resource === "roomId" && block.resourceId === roomId)) {
            results.push({ specialistId: specialist.id, start, end, roomId });
          }
        }
      }
    }
  }

  return results.sort((a, b) => a.start - b.start);
}

export function availability(query: Search, appointments: Appointment[], now: number, blocks: ResourceBlock[] = []): Slot[] {
  const seen = new Set<string>();
  const slots: Slot[] = [];
  for (const { specialistId, start, end } of findSlots(query, appointments, now, blocks)) {
    const key = specialistId + ":" + start;
    if (seen.has(key)) continue;
    seen.add(key);
    slots.push({ specialistId, start, end });
  }
  return slots;
}

export function applyCommand(command: BookingCommand, appointments: Appointment[], now: number, newId: () => string, blocks: ResourceBlock[] = []): Appointment {
  const current = command.kind === "create" ? undefined : appointments.find((visit) => visit.id === command.id);
  if (command.kind !== "create" && !current) throw new BookingError("NOT_FOUND", "Nie znaleziono wizyty.", 404);
  if (current && command.kind !== "create" && (current.version !== command.version || current.status !== "confirmed")) {
    throw new BookingError("STALE_VERSION", "Wizyta została już zmieniona. Odśwież kalendarz.", 409);
  }
  if (current && current.start <= now) throw new BookingError("VISIT_STARTED", "Termin wizyty już minął lub wizyta trwa.", 409);
  if (command.kind === "cancel" && current) return { ...current, status: "cancelled", version: current.version + 1 };
  if (command.kind === "cancel") throw new BookingError("NOT_FOUND", "Nie znaleziono wizyty.", 404);

  const { choice } = command;
  if (current && current.serviceId !== choice.serviceId) throw new BookingError("INVALID_SERVICE", "Przy przełożeniu zachowaj usługę.", 422);
  const options = findSlots(
    { ...choice, day: localDay(choice.start) },
    appointments.filter((visit) => visit.id !== current?.id),
    now,
    blocks,
  );
  const slot = options.find((option) => option.start === choice.start && (!choice.roomId || choice.roomId === option.roomId));
  if (!slot) throw new BookingError("SLOT_UNAVAILABLE", "Ten termin jest już niedostępny. Wybierz inny.", 409);
  return { ...slot, serviceId: choice.serviceId, id: current?.id ?? newId(), version: (current?.version ?? 0) + 1, status: "confirmed" };
}

export function applyBlock(command: BlockCommand, { visits, blocks }: Calendar, now: number, newId: () => string): ResourceBlock {
  if (command.kind === "unblock") {
    const block = blocks.find((item) => item.id === command.id);
    if (!block) throw new BookingError("NOT_FOUND", "Ta blokada została już usunięta.", 404);
    return { ...block };
  }
  const { block } = command;
  const resources = block.resource === "specialistId" ? specialists : rooms;
  if (!(block.resource === "specialistId" || block.resource === "roomId")
    || !resources.some((item) => item.id === block.resourceId)
    || !Number.isSafeInteger(block.start) || !Number.isSafeInteger(block.end)
    || block.start < now || block.start > now + 91 * 86_400_000 || block.end <= block.start || block.end - block.start > 24 * 3_600_000
    || block.start % halfHour !== 0 || block.end % halfHour !== 0
    || localDay(block.start) !== localDay(block.end)
    || localDay(block.start) > addDays(localDay(now), 90)) {
    throw new BookingError("INVALID_BLOCK", "Wybierz przyszły przedział w jednym dniu, krok 30 minut i maksymalnie 90 dni naprzód.", 422);
  }
  const conflicts = visits.filter((visit) => visit.status === "confirmed" && visit[block.resource] === block.resourceId
    && visit.start < block.end && block.start < visit.end);
  if (conflicts.length) {
    const times = conflicts.map(timeLabel).join(", ");
    throw new BookingError("APPOINTMENT_CONFLICT", `Blokada koliduje z wizytami: ${times}. Przełóż lub odwołaj je przed dodaniem blokady.`, 409);
  }
  if (blocks.some((other) => other.resource === block.resource && other.resourceId === block.resourceId
    && other.start < block.end && block.start < other.end)) {
    throw new BookingError("BLOCK_CONFLICT", "Ten zasób ma już blokadę w tym przedziale.", 409);
  }
  return { ...block, id: newId() };
}
