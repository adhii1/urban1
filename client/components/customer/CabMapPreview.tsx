'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

type MapLocation = { address: string; coordinates: [number, number] };

function markerIcon(label: string, kind: 'pickup' | 'stop' | 'drop') {
  const color = kind === 'pickup' ? '#117a53' : kind === 'drop' ? '#1d3640' : '#8b6a36';
  return L.divIcon({
    className: '',
    html: `<span style="display:grid;place-items:center;width:32px;height:32px;border:3px solid #fff;border-radius:50%;background:${color};color:#fff;font:700 12px system-ui;box-shadow:0 3px 12px #152d3540">${label}</span>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

export default function CabMapPreview({ pickup, drop, stops }: { pickup: MapLocation | null; drop: MapLocation | null; stops: MapLocation[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    mapRef.current?.remove();
    const map = L.map(containerRef.current, { zoomControl: false, scrollWheelZoom: false, dragging: false, doubleClickZoom: false, boxZoom: false, keyboard: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    const places: Array<{ location: MapLocation; kind: 'pickup' | 'stop' | 'drop'; label: string }> = [];
    if (pickup) places.push({ location: pickup, kind: 'pickup', label: 'A' });
    stops.forEach((location, index) => places.push({ location, kind: 'stop', label: String(index + 1) }));
    if (drop) places.push({ location: drop, kind: 'drop', label: 'B' });

    for (const place of places) {
      const [lng, lat] = place.location.coordinates;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      L.marker([lat, lng], { icon: markerIcon(place.label, place.kind) })
        .addTo(map)
        .bindTooltip(place.location.address, { direction: 'top', offset: [0, -17] });
    }

    const points = places.map(({ location }) => [location.coordinates[1], location.coordinates[0]] as [number, number])
      .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
    if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [55, 55], maxZoom: 14 });
    else if (points.length === 1) map.setView(points[0], 14);
    else map.setView([12.9716, 77.5946], 12);

    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, [pickup, drop, stops]);

  return <div ref={containerRef} className="cab-map-preview" role="img" aria-label={pickup && drop ? 'Map showing pickup and destination markers' : 'Bengaluru map preview'} />;
}
