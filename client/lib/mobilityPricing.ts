// Reference rates transcribed from the supplied Urban Commuto pricing sheet.
// They are planning examples; the booking API remains the source of the payable fare.
export type CommutoPlan = 'DailyGo' | 'Hybrid' | 'Flexy';
export type CommutoPeriod = 'weekly' | 'fifteenDays' | 'monthly';
export type CorporateVehicle = 'Sedan' | 'MUV' | 'SUV';
export type CabVehicle = 'Hatchback' | 'Sedan' | 'SUV';

export const DISTANCE_LABELS = ['0–5 km', '5–10 km', '10–15 km', '15–20 km', '20–30 km', '30+ km'] as const;

const subscriptionRates: Record<CommutoPlan, Partial<Record<CommutoPeriod, number[]>>> = {
  DailyGo: {
    weekly: [699, 999, 1299, 1599, 1899],
    fifteenDays: [1399, 1999, 2499, 2999, 3499],
    monthly: [2499, 3499, 4499, 5499, 6499],
  },
  Hybrid: {
    fifteenDays: [1299, 1699, 2099, 2499, 2999],
    monthly: [2199, 2999, 3799, 4599, 5499],
  },
  Flexy: {
    fifteenDays: [999, 1399, 1799, 2199, 2599],
    monthly: [1799, 2499, 3199, 3899, 4699],
  },
};

const corporateRates: Record<CorporateVehicle, number[]> = {
  Sedan: [650, 750, 850, 1000],
  MUV: [750, 850, 950, 1100],
  SUV: [850, 950, 1050, 1200],
};

export const CAB_RATES_PER_KM: Record<CabVehicle, number> = {
  Hatchback: 18,
  Sedan: 24,
  SUV: 32,
};

export const COMMUTO_PERIODS: Record<CommutoPlan, { value: CommutoPeriod; label: string }[]> = {
  DailyGo: [
    { value: 'weekly', label: '7 days' },
    { value: 'fifteenDays', label: '15 days' },
    { value: 'monthly', label: '30 days' },
  ],
  Hybrid: [
    { value: 'fifteenDays', label: '15 days' },
    { value: 'monthly', label: '30 days' },
  ],
  Flexy: [
    { value: 'fifteenDays', label: '15 days' },
    { value: 'monthly', label: '30 days' },
  ],
};

export function distanceBand(distanceKm: number, type: 'subscription' | 'corporate'): number | null {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return null;
  const limits = type === 'subscription' ? [5, 10, 15, 20, 30] : [10, 15, 20, 30];
  const band = limits.findIndex((limit) => distanceKm <= limit);
  return band < 0 ? null : band;
}

export function subscriptionQuote(distanceKm: number, plan: CommutoPlan, period: CommutoPeriod): number | null {
  const band = distanceBand(distanceKm, 'subscription');
  return band == null ? null : subscriptionRates[plan][period]?.[band] ?? null;
}

export function corporateQuote(distanceKm: number, vehicle: CorporateVehicle): number | null {
  const band = distanceBand(distanceKm, 'corporate');
  return band == null ? null : corporateRates[vehicle][band];
}

export function cabQuote(distanceKm: number, vehicle: CabVehicle): number | null {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return null;
  return Math.round(distanceKm * CAB_RATES_PER_KM[vehicle]);
}

export function inr(value: number): string {
  return `₹${value.toLocaleString('en-IN')}`;
}
