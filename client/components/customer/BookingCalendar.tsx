'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { CustomerAction, CustomerSurface } from './CustomerPrimitives';

export type CalendarPattern = 'single' | 'multiple' | 'range';

type Props = {
  dates: string[];
  onDatesChange: (dates: string[]) => void;
  pattern?: CalendarPattern;
  title?: string;
  minDate?: string;
  maxDate?: string;
  maxDates?: number;
  showLegend?: boolean;
};

export const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function BookingCalendar({ dates, onDatesChange, pattern = 'single', title = 'Select travel date(s)', minDate = dateKey(new Date()), maxDate, maxDates = 30, showLegend = false }: Props) {
  const [month, setMonth] = useState(() => {
    const first = dates[0] ? new Date(`${dates[0]}T12:00:00`) : new Date();
    return new Date(first.getFullYear(), first.getMonth(), 1);
  });
  const [rangeAnchor, setRangeAnchor] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState('');
  const cells = useMemo(() => {
    const offset = (month.getDay() + 6) % 7;
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const cellCount = Math.ceil((offset + days) / 7) * 7;
    return [...Array<null>(offset).fill(null), ...Array.from({ length: days }, (_, index) => index + 1), ...Array<null>(cellCount - offset - days).fill(null)];
  }, [month]);

  const choose = (day: number) => {
    const chosen = dateKey(new Date(month.getFullYear(), month.getMonth(), day));
    setSelectionError('');
    if (pattern === 'single') { onDatesChange([chosen]); return; }
    if (pattern === 'multiple') {
      if (!dates.includes(chosen) && dates.length >= maxDates) { setSelectionError(`Choose no more than ${maxDates} dates.`); return; }
      onDatesChange(dates.includes(chosen) ? dates.filter((value) => value !== chosen) : [...dates, chosen].sort().slice(0, maxDates));
      return;
    }
    if (!rangeAnchor) { setRangeAnchor(chosen); onDatesChange([chosen]); return; }
    const start = new Date(`${(rangeAnchor < chosen ? rangeAnchor : chosen)}T12:00:00`);
    const end = rangeAnchor > chosen ? rangeAnchor : chosen;
    const totalDays = Math.round((new Date(`${end}T12:00:00`).getTime() - start.getTime()) / 86400000) + 1;
    if (totalDays > maxDates) { setSelectionError(`Choose a range of no more than ${maxDates} days.`); setRangeAnchor(null); onDatesChange([]); return; }
    const filled: string[] = [];
    while (dateKey(start) <= end && filled.length < maxDates) {
      if (dateKey(start) >= minDate && (!maxDate || dateKey(start) <= maxDate)) filled.push(dateKey(start));
      start.setDate(start.getDate() + 1);
    }
    onDatesChange(filled);
    setRangeAnchor(null);
  };

  return <CustomerSurface asChild><section className="booking-calendar" aria-label={title}>
    <h3><CalendarDays size={21} /> {title}</h3>
    <div className="booking-calendar-month">
      <CustomerAction tone="quiet" aria-label="Previous month" disabled={new Date(month.getFullYear(), month.getMonth() + 1, 0) < new Date(`${minDate}T00:00:00`)} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={21} /></CustomerAction>
      <strong>{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</strong>
      <CustomerAction tone="quiet" aria-label="Next month" disabled={Boolean(maxDate && dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 1)) > maxDate)} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={21} /></CustomerAction>
    </div>
    <div className="booking-calendar-grid">
      {names.map((name) => <span className="booking-calendar-weekday" key={name}>{name}</span>)}
      {cells.map((day, index) => {
        if (!day) return <span key={`blank-${index}`} />;
        const value = dateKey(new Date(month.getFullYear(), month.getMonth(), day));
        const selected = dates.includes(value);
        const weekend = [0, 6].includes(new Date(`${value}T12:00:00`).getDay());
        return <button type="button" key={value} disabled={value < minDate || Boolean(maxDate && value > maxDate)} aria-label={new Date(`${value}T12:00:00`).toLocaleDateString('en-IN', { dateStyle: 'full' })} aria-pressed={selected} className={`${selected ? 'selected' : ''} ${weekend ? 'weekend' : ''}`} onClick={() => choose(day)}>{day}</button>;
      })}
    </div>
    {showLegend && <div className="booking-calendar-legend"><span><i className="selected" /> Selected Date</span><span><i className="weekend" /> Weekend (Working)</span><span><i /> Available Date</span></div>}
    <p className="booking-calendar-help" role={selectionError ? 'alert' : 'status'}>{selectionError || (pattern === 'range' ? (rangeAnchor ? 'Now choose the last day of your range.' : dates.length > 1 ? `${dates.length} days selected. Choose a new start date to change the range.` : 'Choose the first and last day of your date range.') : pattern === 'multiple' ? `${dates.length} of ${maxDates} dates selected. Tap a selected date to remove it.` : dates[0] ? `Selected: ${new Date(`${dates[0]}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}.` : 'Choose your travel date.')}</p>
  </section></CustomerSurface>;
}
