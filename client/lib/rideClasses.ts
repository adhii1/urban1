export type RideClassKey = 'GO' | 'PREMIER' | 'XL';

export interface RideClass {
  key: RideClassKey;
  name: string;
  tagline: string;
  capacity: number;
  multiplier: number;
  etaMinutes: number;
}

// Mirrors services/fareService.js RIDE_CLASSES. Estimates shown in the UI are
// informational; the server calculates the authoritative fare for the class.
export const RIDE_CLASSES: RideClass[] = [
  { key: 'GO', name: 'Uber Go', tagline: 'Affordable everyday rides', capacity: 4, multiplier: 1, etaMinutes: 3 },
  { key: 'PREMIER', name: 'Premier', tagline: 'Newer cars, top-rated drivers', capacity: 4, multiplier: 1.35, etaMinutes: 5 },
  { key: 'XL', name: 'XL', tagline: 'Extra room for groups', capacity: 6, multiplier: 1.6, etaMinutes: 7 },
];

export function fareForClass(baseFare: number, rideClass: RideClassKey) {
  const config = RIDE_CLASSES.find((item) => item.key === rideClass) || RIDE_CLASSES[0];
  return Math.max(40, Math.round(baseFare * config.multiplier));
}