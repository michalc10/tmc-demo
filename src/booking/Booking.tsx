import { useEffect, useRef, useState } from "react";
import { backedByServer, listAppointments, saveAppointment, searchSlots } from "./client";
import { addDays, BookingError, dayLabel, localDay, localTime, rooms, specialistName, specialists, timeLabel, visitServices } from "./model";
import type { Appointment, BookingCommand, Slot } from "./model";
import "./booking.css";

type Props = {
  staff?: boolean;
  moving?: Appointment;
  onSaved?: (visit: Appointment) => void;
};

function message(error: unknown): string {
  return error instanceof BookingError ? error.message : "Nie można połączyć się z kalendarzem. Spróbuj ponownie.";
}

export function Booking({ staff = false, moving, onSaved }: Props) {
  const [serviceId, setServiceId] = useState(moving?.serviceId ?? visitServices[0].id);
  const [specialistId, setSpecialistId] = useState(moving?.specialistId ?? "");
  const [roomId, setRoomId] = useState("");
  const [day, setDay] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [selected, setSelected] = useState<Slot>();
  const [saved, setSaved] = useState<Appointment>();
  const [error, setError] = useState("");
  const [searchError, setSearchError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const request = useRef<BookingCommand>(undefined);
  const resultRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const service = visitServices.find((item) => item.id === serviceId)!;
  const today = localDay(Date.now());

  useEffect(() => {
    let active = true;
    searchSlots({ serviceId, specialistId, day, roomId }, moving?.id).then(
      (options) => { if (active) setSlots(options); },
      (reason) => { if (active) setSearchError(message(reason)); },
    );
    return () => { active = false; };
  }, [serviceId, specialistId, day, roomId, moving?.id, refresh]);

  useEffect(() => {
    if (saved) resultRef.current?.focus();
    else if (selected) confirmRef.current?.focus();
  }, [saved, selected]);

  function resetResults() {
    setSlots(null);
    setSelected(undefined);
    setSaved(undefined);
    setError("");
    setSearchError("");
    request.current = undefined;
  }

  function reload() {
    resetResults();
    setRefresh((value) => value + 1);
  }

  async function submit() {
    if (!selected || inFlight.current) return;
    const choice = { serviceId, specialistId: selected.specialistId, start: selected.start, roomId: roomId || undefined };
    const command: BookingCommand = request.current ?? (moving
      ? { kind: "move", key: crypto.randomUUID(), id: moving.id, version: moving.version, choice }
      : { kind: "create", key: crypto.randomUUID(), choice });
    request.current = command;
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      const visit = await saveAppointment(command);
      setSaved(visit);
      setSelected(undefined);
      setRefresh((value) => value + 1);
      onSaved?.(visit);
    } catch (reason) {
      if (reason instanceof BookingError && reason.code === "SLOT_UNAVAILABLE") reload();
      setError(message(reason));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const seen = new Set<number>();
  const firstSlots = slots?.filter((slot) => {
    if (seen.has(slot.start)) return false;
    seen.add(slot.start);
    return true;
  }).slice(0, 3);
  const shown = expanded && day ? slots : firstSlots;

  return (
    <section className="tmc-booking" id={staff ? "edycja-wizyty" : "rezerwacja"} aria-label={staff ? "Formularz recepcji" : "Rezerwacja demonstracyjna"}>
      {!staff && <div className="tmc-booking-intro">
        <p className="tmc-eyebrow"><span aria-hidden="true" /> Rezerwacja online · demo</p>
        <h2>Wybierz dogodny termin</h2>
        <p>Zobacz przykładowy grafik. Nazwiska i godziny w formularzu są fikcyjne. W sprawie rzeczywistej wizyty zadzwoń pod <a href="tel:+48857445534">85 744 55 34</a>.</p>
      </div>}
      <div className="tmc-booking-card" aria-busy={saving}>
        {moving && <p className="booking-current"><strong>Obecny termin</strong> {dayLabel(moving.start)} · {timeLabel(moving)} · {specialistName(moving.specialistId)}</p>}
        <fieldset disabled={saving} className="booking-filters">
          <label>Usługa
            <select value={serviceId} disabled={Boolean(moving)} onChange={(event) => {
              const next = visitServices.find((item) => item.id === event.target.value)!;
              resetResults();
              if (!(next.specialists as readonly string[]).includes(specialistId)) setSpecialistId("");
              setRoomId("");
              setServiceId(next.id);
            }}>
              {visitServices.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.minutes} min</option>)}
            </select>
          </label>
          <label>Specjalista
            <select value={specialistId} onChange={(event) => { resetResults(); setSpecialistId(event.target.value); }}>
              <option value="">Pierwszy dostępny</option>
              {specialists.filter((person) => (service.specialists as readonly string[]).includes(person.id)).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
          {staff && <label>Gabinet
            <select value={roomId} onChange={(event) => { resetResults(); setRoomId(event.target.value); }}>
              <option value="">Dobierz automatycznie</option>
              {rooms.filter((room) => (service.rooms as readonly string[]).includes(room.id)).map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
            </select>
          </label>}
          {expanded && <label>Dzień wizyty
            <input type="date" min={today} max={addDays(today, 30)} value={day} onChange={(event) => { resetResults(); setDay(event.target.value); }} />
          </label>}
        </fieldset>
        <div className="booking-results-head">
          <h3>{day ? "Godziny w wybranym dniu" : "Najbliższe terminy"}</h3>
          <button type="button" className="booking-text-action" disabled={saving} onClick={() => {
            if (expanded && day) { resetResults(); setDay(""); }
            setExpanded(!expanded);
          }}>{expanded ? "Wróć do najbliższych" : "Wybierz inny dzień"}</button>
        </div>
        {error && <p role="alert" className="booking-alert">{error}</p>}
        {searchError && <p role="alert" className="booking-alert">{searchError} <button type="button" onClick={reload}>Spróbuj ponownie</button></p>}
        {!slots && !searchError && <p role="status">Sprawdzamy dostępność…</p>}
        {shown?.length === 0 && <p role="status">Brak wolnych terminów dla tego wyboru. Zmień dzień{specialistId ? " lub wybierz innego specjalistę" : ""}.</p>}
        {Boolean(shown?.length) && <ul className="booking-slots">
          {shown?.map((slot) => {
            const active = selected?.start === slot.start && selected.specialistId === slot.specialistId;
            return <li key={slot.start + ":" + slot.specialistId}>
              <button type="button" disabled={saving} aria-pressed={active} onClick={() => {
                if (!active) request.current = undefined;
                setSelected(slot); setSaved(undefined); setError("");
              }}>
                <span>{dayLabel(slot.start)}</span><strong>{timeLabel(slot)}</strong><span>{specialistName(slot.specialistId)}</span>
              </button>
            </li>;
          })}
        </ul>}
        {selected && <div className="booking-confirm" tabIndex={-1} ref={confirmRef}>
          <div><strong>{moving ? "Nowy termin" : service.name}</strong><p>{dayLabel(selected.start)} · {timeLabel(selected)} · {specialistName(selected.specialistId)}</p></div>
          <button type="button" className="tmc-button tmc-button-primary" disabled={saving} onClick={() => void submit()}>
            {saving ? "Zapisujemy…" : moving ? "Potwierdź przełożenie" : "Zarezerwuj w demo"}
          </button>
        </div>}
        {saved && <div className="booking-confirm booking-success" role="status" tabIndex={-1} ref={resultRef}>
          <div><strong>Wizyta demonstracyjna zapisana</strong><p>{dayLabel(saved.start)} · {timeLabel(saved)} · {specialistName(saved.specialistId)}</p></div>
          <button type="button" className="booking-text-action" onClick={reload}>Wybierz kolejny termin</button>
        </div>}
      </div>
    </section>
  );
}

export function Reception() {
  const [day, setDay] = useState(localDay(Date.now()));
  const [group, setGroup] = useState<"specialistId" | "roomId">("specialistId");
  const [visits, setVisits] = useState<Appointment[] | null>(null);
  const [editing, setEditing] = useState<Appointment | "new">();
  const [cancelling, setCancelling] = useState<Appointment>();
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const editRef = useRef<HTMLDivElement>(null);
  const cancelRequest = useRef<BookingCommand>(undefined);

  useEffect(() => {
    let active = true;
    listAppointments().then((items) => { if (active) setVisits(items); }, (reason) => { if (active) setError(message(reason)); });
    return () => { active = false; };
  }, [revision]);

  useEffect(() => { if (editing) editRef.current?.focus(); }, [editing]);

  function updated(visit: Appointment, feedback: string) {
    setDay(localDay(visit.start)); setEditing(undefined); setCancelling(undefined);
    cancelRequest.current = undefined;
    setStatus(feedback); setRevision((value) => value + 1);
  }

  async function cancel() {
    if (!cancelling || busy) return;
    const command: BookingCommand = cancelRequest.current ?? {
      kind: "cancel", key: crypto.randomUUID(), id: cancelling.id, version: cancelling.version,
    };
    cancelRequest.current = command;
    setBusy(true); setError("");
    try {
      updated(await saveAppointment(command), "Wizyta została odwołana. Termin jest ponownie dostępny.");
    } catch (reason) {
      setError(message(reason));
      if (reason instanceof BookingError && reason.code === "STALE_VERSION") {
        setCancelling(undefined); setRevision((value) => value + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  const columns = group === "specialistId" ? specialists : rooms;
  return (
    <main className="tmc-booking tmc-reception" id="tmc-main" tabIndex={-1}>
      <div className="reception-heading">
        <div><p className="tmc-eyebrow"><span aria-hidden="true" /> Recepcja · demo</p><h1>Kalendarz wizyt</h1>
          <p>Grafik fikcyjny. {backedByServer ? "Zmiany zapisują się w lokalnej bazie demonstracyjnej." : "Zmiany są widoczne w tej karcie do jej odświeżenia."}</p></div>
        <button type="button" className="tmc-button tmc-button-primary" onClick={() => setEditing("new")}>Nowa wizyta</button>
      </div>
      <div className="reception-toolbar">
        <div className="booking-date-nav">
          <button type="button" aria-label="Poprzedni dzień" onClick={() => setDay(addDays(day, -1))}>‹</button>
          <label><span className="booking-sr-only">Dzień kalendarza</span><input type="date" value={day} onChange={(event) => { if (event.target.value) setDay(event.target.value); }} /></label>
          <button type="button" aria-label="Następny dzień" onClick={() => setDay(addDays(day, 1))}>›</button>
          <button type="button" onClick={() => setDay(localDay(Date.now()))}>Dziś</button>
        </div>
        <div className="booking-view-toggle" aria-label="Grupowanie wizyt" role="group">
          <button type="button" aria-pressed={group === "specialistId"} onClick={() => setGroup("specialistId")}>Specjaliści</button>
          <button type="button" aria-pressed={group === "roomId"} onClick={() => setGroup("roomId")}>Gabinety</button>
        </div>
      </div>
      <h2 className="reception-day">{dayLabel(localTime(day, 12))}</h2>
      {status && <p className="booking-success" role="status">{status}</p>}
      {error && <p className="booking-alert" role="alert">{error} <button type="button" onClick={() => { setError(""); setRevision((value) => value + 1); }}>Odśwież</button></p>}
      {!visits && !error && <p role="status">Wczytujemy grafik…</p>}
      {visits && <div className="reception-grid">
        {columns.map((column) => {
          const daily = visits.filter((visit) => localDay(visit.start) === day && visit[group] === column.id && visit.status === "confirmed")
            .sort((a, b) => a.start - b.start);
          return <section className="reception-column" key={column.id}>
            <h3>{column.name}</h3>
            {daily.length === 0 && <p className="reception-empty">Brak zaplanowanych wizyt</p>}
            {daily.map((visit) => <article className="reception-visit" key={visit.id}>
              <strong>{timeLabel(visit)}</strong><h4>{visitServices.find((item) => item.id === visit.serviceId)?.name}</h4>
              <p>{group === "roomId" ? specialistName(visit.specialistId) : rooms.find((room) => room.id === visit.roomId)?.name}</p>
              {visit.start > Date.now() && <div className="reception-actions">
                <button type="button" onClick={() => setEditing(visit)}>Przełóż</button>
                <button type="button" onClick={() => { cancelRequest.current = undefined; setCancelling(visit); setError(""); }}>Odwołaj</button>
              </div>}
            </article>)}
          </section>;
        })}
      </div>}
      {cancelling && <div className="booking-confirm" role="group" aria-label="Potwierdzenie odwołania wizyty">
        <p>Odwołać wizytę {dayLabel(cancelling.start)} o {timeLabel(cancelling)}?</p>
        <div className="reception-actions"><button type="button" disabled={busy} onClick={() => void cancel()}>{busy ? "Zapisujemy…" : "Tak, odwołaj"}</button>
          <button type="button" disabled={busy} onClick={() => setCancelling(undefined)}>Wróć</button></div>
      </div>}
      {editing && <div ref={editRef} tabIndex={-1} className="reception-editor">
        <div className="booking-results-head"><h2>{editing === "new" ? "Nowa wizyta" : "Przełóż wizytę"}</h2>
          <button type="button" className="booking-text-action" onClick={() => setEditing(undefined)}>Zamknij formularz</button></div>
        <Booking key={editing === "new" ? "new" : editing.id} staff moving={editing === "new" ? undefined : editing}
          onSaved={(visit) => updated(visit, "Zmiana została zapisana w grafiku.")} />
      </div>}
    </main>
  );
}
