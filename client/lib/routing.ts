'use client';

/**
 * Road-following routes for live maps.
 *
 * Uses the public OSRM demo server (OpenStreetMap road graph) so the rider
 * sees the same streets the driver will actually drive. Results are cached
 * in-memory and every failure falls back to a straight line between points,
 * so the map never blocks on a third-party network call.
 */

export type LngLat = [number, number];

export interface RouteResult {
  /** Leaflet-ready [lat, lng] pairs. */
  latlngs: Array<[number, number]>;
  distanceKm: number;
  durationMinutes: number;
  /** True when OSRM answered, false when we drew a straight line. */
  routed: boolean;
}

const OSRM_ENDPOINT = 'https://router.project-osrm.org/route/v1/driving';
const CACHE = new Map<string, RouteResult>();
const MAX_CACHE_ENTRIES = 80;
const REQUEST_TIMEOUT_MS = 6000;

function keyFor(points: LngLat[]) {
  return points.map(([lng, lat]) => `${lng.toFixed(4)},${lat.toFixed(4)}`).join(';');
}

function haversineKm(a: LngLat, b: LngLat) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const [lng1, lat1] = a;
  const [lng2, lat2] = b;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function straightLine(points: LngLat[]): RouteResult {
  let distanceKm = 0;
  for (let index = 1; index < points.length; index += 1) {
    distanceKm += haversineKm(points[index - 1], points[index]);
  }
  return {
    latlngs: points.map(([lng, lat]) => [lat, lng]),
    distanceKm: Math.round(distanceKm * 100) / 100,
    durationMinutes: Math.max(1, Math.round((distanceKm / 22) * 60)),
    routed: false,
  };
}

/**
 * Fetch a driving route through the given [lng, lat] waypoints.
 * Returns a straight-line fallback when the routing service is unreachable.
 */
export async function fetchRoute(points: LngLat[], signal?: AbortSignal): Promise<RouteResult> {
  const clean = points.filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat) && !(lng === 0 && lat === 0));
  if (clean.length < 2) return straightLine(clean.length ? clean : points);

  const key = keyFor(clean);
  const cached = CACHE.get(key);
  if (cached) return cached;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });

  try {
    const coordinates = clean.map(([lng, lat]) => `${lng},${lat}`).join(';');
    const response = await fetch(`${OSRM_ENDPOINT}/${coordinates}?overview=full&geometries=geojson&steps=false`, {
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Routing failed: ${response.status}`);
    const payload = await response.json();
    const route = payload?.routes?.[0];
    if (!route?.geometry?.coordinates?.length) throw new Error('Routing returned no geometry');

    const result: RouteResult = {
      latlngs: route.geometry.coordinates.map(([lng, lat]: LngLat) => [lat, lng]),
      distanceKm: Math.round((route.distance / 1000) * 100) / 100,
      durationMinutes: Math.max(1, Math.round(route.duration / 60)),
      routed: true,
    };
    if (CACHE.size >= MAX_CACHE_ENTRIES) CACHE.delete(CACHE.keys().next().value as string);
    CACHE.set(key, result);
    return result;
  } catch {
    return straightLine(clean);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export function bearingBetween(from: LngLat, to: LngLat) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const [lng1, lat1] = from;
  const [lng2, lat2] = to;
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}