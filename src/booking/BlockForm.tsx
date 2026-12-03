import { useRef, useState } from "react";
import { saveBlock } from "./client";
import { addDays, BookingError, localDay, localTime, rooms, specialists, validDay } from "./model";
import type { BlockCommand, ResourceBlock } from "./model";

const hours = Array.from({ length: 19 }, (_, index) => {
  const minutes = 8 * 60 + index * 30;
  return { minutes, label: `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}` };
});

function startOptions(day: string, now: number) {
  if (!validDay(day)) return [];
  const opening = localTime(day, 8);
  return hours.slice(0, -1).filter((hour) => opening + (hour.minutes - 8 * 60) * 60_000 >= now);
}

export function BlockForm({ initialDay, onSaved }: { initialDay: string; onSaved: (block: ResourceBlock) => void }) {
  const [openedAt] = useState(Date.now);
  const today = localDay(openedAt);
  const latest = addDays(today, 90);
  const earliest = startOptions(today, openedAt).length ? today : addDays(today, 1);
  const [day, setDay] = useState(initialDay < earliest || initialDay > latest ? earliest : initialDay);
  const [resource, setResource] = useState<ResourceBlock["resource"]>("roomId");
  const [resourceId, setResourceId] = useState<string>(rooms[0].id);
  const [start, setStart] = useState(() => startOptions(day, openedAt)[0].minutes);
  const [end, setEnd] = useState(() => Math.max(16 * 60, start + 30));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<BlockCommand>(undefined);
  const inFlight = useRef(false);
  const items = resource === "roomId" ? rooms : specialists;

  async function submit() {
    if (inFlight.current) return;
    const at = (minutes: number) => localTime(day, Math.floor(minutes / 60)) + minutes % 60 * 60_000;
    const block = { resource, resourceId, start: at(start), end: at(end) };
    const command: BlockCommand = pending.current ?? { kind: "block", key: crypto.randomUUID(), block };
    pending.current = command;
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      onSaved(await saveBlock(command));
    } catch (reason) {
      setError(reason instanceof BookingError ? reason.message : "Nie udało się potwierdzić zapisu. Spróbuj ponownie.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <form className="block-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}
    onChange={() => { pending.current = undefined; setError(""); }}>
    <p>Ustaw przerwę, nieobecność lub zamknięcie gabinetu. Umówione wizyty wymagają najpierw przełożenia lub odwołania.</p>
    <fieldset className="booking-filters" disabled={saving}>
      <label>Typ blokady
        <select aria-label="Typ blokady" value={resource} onChange={(event) => {
          const next = event.target.value === "roomId" ? "roomId" : "specialistId";
          setResource(next);
          setResourceId(next === "roomId" ? rooms[0].id : specialists[0].id);
        }}>
          <option value="roomId">Gabinet</option>
          <option value="specialistId">Specjalista</option>
        </select>
      </label>
      <label>{resource === "roomId" ? "Gabinet" : "Specjalista"}
        <select aria-label={resource === "roomId" ? "Gabinet" : "Specjalista"} value={resourceId} onChange={(event) => setResourceId(event.target.value)}>
          {items.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label>Dzień blokady
        <input required type="date" min={earliest} max={latest} value={day} onChange={(event) => {
          const next = event.target.value;
          setDay(next);
          const firstStart = startOptions(next, openedAt)[0]?.minutes;
          if (firstStart !== undefined && start < firstStart) {
            setStart(firstStart);
            setEnd(Math.max(end, firstStart + 30));
          }
        }} />
      </label>
      <label>Od
        <select aria-label="Od" value={start} onChange={(event) => {
          const next = Number(event.target.value);
          setStart(next);
          if (end <= next) setEnd(next + 30);
        }}>
          {startOptions(day, openedAt).map((hour) => <option key={hour.minutes} value={hour.minutes}>{hour.label}</option>)}
        </select>
      </label>
      <label>Do
        <select aria-label="Do" value={end} onChange={(event) => setEnd(Number(event.target.value))}>
          {hours.filter((hour) => hour.minutes > start).map((hour) => <option key={hour.minutes} value={hour.minutes}>{hour.label}</option>)}
        </select>
      </label>
    </fieldset>
    {error && <p className="booking-alert" role="alert">{error}</p>}
    <button className="tmc-button tmc-button-primary" type="submit" disabled={saving}>{saving ? "Zapisujemy…" : "Zapisz blokadę"}</button>
  </form>;
}
