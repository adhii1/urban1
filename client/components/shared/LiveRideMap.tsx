'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { bearingBetween, fetchRoute, type LngLat } from '@/lib/routing';

export interface MapPoint {
  coordinates: [number, number];
  address?: string;
}

interface LiveRideMapProps {
  driver?: MapPoint | null;
  pickup?: MapPoint | null;
  drop?: MapPoint | null;
  stops?: MapPoint[];
  status?: string;
  height?: string;
  className?: string;
  interactive?: boolean;
  /** Shows the pickup-to-destination line under the live driver route. */
  showTripRoute?: boolean;
  onRouteInfo?: (info: { distanceKm: number; durationMinutes: number; routed: boolean }) => void;
}

const INK = '#111111';
const GREEN = '#197a54';
const PICKUP = '#197a54';
const DROP = '#111111';
const STOP = '#8a5a13';

function dotIcon(color: string, label: string, size = 30) {
  return L.divIcon({
    className: 'live-map-dot',
    html: `<span style="display:grid;place-items:center;width:${size}px;height:${size}px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.28);color:#fff;font:700 12px/1 system-ui">${label}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function driverIcon(heading: number) {
  return L.divIcon({
    className: 'live-map-driver',
    html: `<span class="live-map-driver-pulse" style="display:grid;place-items:center;width:42px;height:42px;border-radius:50%;background:${INK};border:3px solid #fff;box-shadow:0 3px 14px rgba(0,0,0,.35);transform:rotate(${heading}deg)">
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l6 16-6-3.5L6 19z" fill="#fff" stroke="none"/></svg>
    </span>`,
    iconSize: [42, 42],
    iconAnchor: [21, 21],
  });
}

const valid = (point?: MapPoint | null) => Boolean(
  point && Number.isFinite(point.coordinates?.[0]) && Number.isFinite(point.coordinates?.[1])
  && !(point.coordinates[0] === 0 && point.coordinates[1] === 0),
);

export default function LiveRideMap({
  driver,
  pickup,
  drop,
  stops = [],
  status,
  height = '100%',
  className = '',
  interactive = true,
  showTripRoute = true,
  onRouteInfo,
}: LiveRideMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const driverMarkerRef = useRef<L.Marker | null>(null);
  const staticMarkersRef = useRef<L.Marker[]>([]);
  const routeLayersRef = useRef<L.Polyline[]>([]);
  const animationRef = useRef<number | null>(null);
  const previousDriverRef = useRef<LngLat | null>(null);
  const onRouteInfoRef = useRef(onRouteInfo);
  const driverKey = valid(driver) ? `${driver!.coordinates[0]},${driver!.coordinates[1]}` : '';
  const pickupKey = valid(pickup) ? `${pickup!.coordinates[0]},${pickup!.coordinates[1]}` : '';
  const dropKey = valid(drop) ? `${drop!.coordinates[0]},${drop!.coordinates[1]}` : '';
  const stopsKey = JSON.stringify(stops.map((stop) => stop.coordinates));

  useEffect(() => { onRouteInfoRef.current = onRouteInfo; }, [onRouteInfo]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: interactive,
      scrollWheelZoom: interactive,
      dragging: interactive,
      doubleClickZoom: interactive,
      boxZoom: false,
      keyboard: interactive,
      attributionControl: true,
    }).setView([12.9716, 77.5946], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);
    mapRef.current = map;
    const resize = () => map.invalidateSize();
    const timer = window.setTimeout(resize, 150);
    window.addEventListener('resize', resize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', resize);
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      map.remove();
      mapRef.current = null;
    };
  }, [interactive]);

  // Static route + pickup/drop/stop markers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;

    staticMarkersRef.current.forEach((marker) => marker.remove());
    staticMarkersRef.current = [];
    routeLayersRef.current.forEach((layer) => layer.remove());
    routeLayersRef.current = [];

    const bounds: L.LatLngExpression[] = [];
    const addMarker = (point: MapPoint, color: string, label: string, title: string) => {
      const [lng, lat] = point.coordinates;
      const marker = L.marker([lat, lng], { icon: dotIcon(color, label), keyboard: false }).addTo(map);
      if (title) marker.bindTooltip(title, { direction: 'top', offset: [0, -16] });
      staticMarkersRef.current.push(marker);
      bounds.push([lat, lng]);
    };

    if (valid(pickup)) addMarker(pickup!, PICKUP, 'A', pickup!.address || 'Pickup');
    stops.forEach((stop, index) => valid(stop) && addMarker(stop, STOP, String(index + 1), stop.address || `Stop ${index + 1}`));
    if (valid(drop)) addMarker(drop!, DROP, 'B', drop!.address || 'Destination');

    const tripPoints: LngLat[] = [];
    if (valid(pickup)) tripPoints.push(pickup!.coordinates);
    stops.forEach((stop) => valid(stop) && tripPoints.push(stop.coordinates));
    if (valid(drop)) tripPoints.push(drop!.coordinates);

    const driverPoints: LngLat[] = [];
    if (valid(driver)) {
      driverPoints.push(driver!.coordinates);
      if (status === 'IN_PROGRESS' || status === 'COMPLETED') {
        if (valid(drop)) driverPoints.push(drop!.coordinates);
      } else if (valid(pickup)) {
        driverPoints.push(pickup!.coordinates);
      }
    }

    if (showTripRoute && tripPoints.length > 1) {
      fetchRoute(tripPoints).then((route) => {
        if (cancelled || !mapRef.current) return;
        const line = L.polyline(route.latlngs, { color: INK, weight: 4, opacity: 0.28, lineCap: 'round', lineJoin: 'round' }).addTo(mapRef.current);
        routeLayersRef.current.push(line);
      });
    }

    if (driverPoints.length > 1) {
      fetchRoute(driverPoints).then((route) => {
        if (cancelled || !mapRef.current) return;
        const line = L.polyline(route.latlngs, {
          color: status === 'IN_PROGRESS' ? GREEN : INK,
          weight: 5,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(mapRef.current);
        routeLayersRef.current.push(line);
        onRouteInfoRef.current?.({ distanceKm: route.distanceKm, durationMinutes: route.durationMinutes, routed: route.routed });
        route.latlngs.forEach((point) => bounds.push(point));
        if (!driverMarkerRef.current) {
          if (bounds.length > 1) mapRef.current.fitBounds(L.latLngBounds(bounds), { padding: [48, 48], maxZoom: 16 });
        }
      });
    }

    if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds), { padding: [48, 48], maxZoom: 16 });
    else if (bounds.length === 1) map.setView(bounds[0] as L.LatLngExpression, 15);

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverKey, pickupKey, dropKey, stopsKey, status, showTripRoute]);

  // Driver marker with smooth movement and heading.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !valid(driver)) return;
    const target: LngLat = [driver!.coordinates[0], driver!.coordinates[1]];
    const previous = previousDriverRef.current;
    const heading = previous ? bearingBetween(previous, target) : 0;

    if (!driverMarkerRef.current) {
      driverMarkerRef.current = L.marker([target[1], target[0]], { icon: driverIcon(heading), zIndexOffset: 1000, keyboard: false }).addTo(map);
      driverMarkerRef.current.bindTooltip('Your driver', { direction: 'top', offset: [0, -20] });
    } else if (previous) {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      const start = performance.now();
      const duration = 900;
      const marker = driverMarkerRef.current;
      marker.setIcon(driverIcon(heading));
      const step = (now: number) => {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - (1 - progress) ** 3;
        const lng = previous[0] + (target[0] - previous[0]) * eased;
        const lat = previous[1] + (target[1] - previous[1]) * eased;
        marker.setLatLng([lat, lng]);
        if (progress < 1) animationRef.current = requestAnimationFrame(step);
      };
      animationRef.current = requestAnimationFrame(step);
    } else {
      driverMarkerRef.current.setLatLng([target[1], target[0]]);
    }
    previousDriverRef.current = target;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverKey]);

  useEffect(() => () => {
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    driverMarkerRef.current?.remove();
    driverMarkerRef.current = null;
  }, []);

  return <div ref={containerRef} className={`live-ride-map ${className}`} style={{ width: '100%', height }} role="img" aria-label="Live map showing your driver and trip route" />;
}