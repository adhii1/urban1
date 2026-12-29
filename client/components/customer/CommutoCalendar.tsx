'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react';
import { CustomerAction, CustomerSurface } from './CustomerPrimitives';

type Props = {
  startDate: string;
  onStartDate: (date: string) => void;
  pickupTime: string;
  onPickupTime: (time: string) => void;
  returnTime: string;
  onReturnTime: (time: string) => void;
  hybrid: boolean;
  selectedDays: number[];
  onToggleDay: (day: number) => void;
};

const weekdayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export default function CommutoCalendar({ startDate, onStartDate, pickupTime, onPickupTime, returnTime, onReturnTime, hybrid, selectedDays, onToggleDay }: Props) {
  const [month, setMonth] = useState(() => { const d = new Date(`${startDate}T12:00:00`); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const today = localDate(new Date());
  const cells = useMemo(() => {
    const offset = (month.getDay() + 6) % 7;
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    return [...Array(offset).fill(null), ...Array.from({ length: days }, (_, index) => index + 1)];
  }, [month]);
  const moveMonth = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1));

  return <div className="commuto-calendar-layout">
    <CustomerSurface asChild><section className="commuto-calendar-card">
      <h3><CalendarDays size={22} /> Select start date</h3>
      <div className="commuto-calendar-month"><CustomerAction tone="quiet" aria-label="Previous month" onClick={() => moveMonth(-1)} disabled={month.getFullYear() === new Date().getFullYear() && month.getMonth() === new Date().getMonth()}><ChevronLeft size={22} /></CustomerAction><strong>{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</strong><CustomerAction tone="quiet" aria-label="Next month" onClick={() => moveMonth(1)}><ChevronRight size={22} /></CustomerAction></div>
      <div className="commuto-calendar-grid">{weekdayNames.map((name) => <span className="commuto-calendar-weekday" key={name}>{name}</span>)}{cells.map((day, index) => {
        if (!day) return <span key={`empty-${index}`} />;
        const date = localDate(new Date(month.getFullYear(), month.getMonth(), day));
        const weekday = new Date(`${date}T12:00:00`).getDay();
        const disabled = date < today || weekday === 0 || weekday === 6;
        return <button type="button" key={date} disabled={disabled} aria-label={date} aria-pressed={date === startDate} className={date === startDate ? 'selected' : ''} onClick={() => onStartDate(date)}>{day}</button>;
      })}</div>
      <p className="commuto-calendar-help">Choose a weekday to start your pass. Weekend service is not part of this plan.</p>
    </section></CustomerSurface>
    <div className="commuto-calendar-side">
      <CustomerSurface asChild><section className="commuto-calendar-card"><h3><Clock3 size={21} /> Select time</h3><div className="commuto-calendar-times"><label>Morning pickup<input type="time" value={pickupTime} onChange={(event) => onPickupTime(event.target.value)} required /></label><label>Evening return<input type="time" value={returnTime} onChange={(event) => onReturnTime(event.target.value)} required /></label></div>{returnTime <= pickupTime && <p className="flow-error" role="alert">Return pickup must be later than morning pickup.</p>}<p className="commuto-calendar-help">You can change the next day’s timings before midnight.</p></section></CustomerSurface>
      <CustomerSurface asChild><section className="commuto-calendar-card"><h3><CalendarDays size={21} /> Travel pattern</h3>{hybrid ? <><p className="commuto-calendar-help">Choose three weekdays each week</p><div className="commuto-calendar-day-picks">{weekdayNames.slice(0, 5).map((name, index) => <button type="button" key={name} className={selectedDays.includes(index + 1) ? 'selected' : ''} aria-pressed={selectedDays.includes(index + 1)} onClick={() => onToggleDay(index + 1)}>{name}</button>)}</div><p className="commuto-calendar-help">{selectedDays.length} of 3 days selected</p></> : <p className="commuto-calendar-pattern">Monday to Friday every week</p>}</section></CustomerSurface>
    </div>
  </div>;
}
