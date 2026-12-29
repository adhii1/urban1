'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface RideMarker {
  _id?: string;
  rideRequestId?: string;
  status?: string;
  customerName?: string;
  pickupLocation?: { address?: string; coordinates?: [number, number] };
  dropLocation?: { address?: string; coordinates?: [number, number] };
  acceptedDriverId?: { name?: string; vehicleNumber?: string; currentLocation?: { coordinates?: [number, number] } };
}

const STATUS_COLORS: Record<string, string> = {
  PENDING: '#F59E0B',
  SCHEDULED: '#8B5CF6',
  ACCEPTED: '#3B82F6',
  DRIVER_ARRIVING: '#3B82F6',
  IN_PROGRESS: '#10B981',
  COMPLETED: '#64748B',
  CANCELLED: '#EF4444',
};

function icon(color: string, label: string, square = false) {
  return L.divIcon({
    className: '',
    html: `<span style="display:grid;place-items:center;width:28px;height:28px;border-radius:${square ? 7 : 14}px;background:${color};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.25);color:#fff;font:800 11px system-ui">${label}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export default function LiveRidesMap({ rides }: { rides: RideMarker[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { zoomControl: true, scrollWheelZoom: false }).setView([12.9716, 77.5946], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => { window.clearTimeout(timer); map.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    const seen = new Set<string>();

    for (const ride of rides) {
      const id = ride._id || ride.rideRequestId || '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const status = ride.status || 'PENDING';
      const color = STATUS_COLORS[status] || '#64748B';
      const pickup = ride.pickupLocation?.coordinates;
      const drop = ride.dropLocation?.coordinates;
      const driver = ride.acceptedDriverId?.currentLocation?.coordinates;

      if (pickup?.length === 2) {
        const marker = L.marker([pickup[1], pickup[0]], { icon: icon(color, 'A') })
          .bindPopup(`<strong>${ride.customerName || 'Ride'}</strong><br/>${status}<br/>${ride.pickupLocation?.address || ''}`);
        layer.addLayer(marker);
        bounds.push([pickup[1], pickup[0]]);
      }
      if (drop?.length === 2) {
        const marker = L.marker([drop[1], drop[0]], { icon: icon('#111111', 'B', true) })
          .bindPopup(`<strong>Drop</strong><br/>${ride.dropLocation?.address || ''}`);
        layer.addLayer(marker);
        bounds.push([drop[1], drop[0]]);
      }
      if (driver?.length === 2) {
        const marker = L.marker([driver[1], driver[0]], { icon: icon('#111111', '◆'), zIndexOffset: 500 })
          .bindPopup(`<strong>${ride.acceptedDriverId?.name || 'Driver'}</strong><br/>${ride.acceptedDriverId?.vehicleNumber || ''}<br/>${status}`);
        layer.addLayer(marker);
        bounds.push([driver[1], driver[0]]);
      }
      if (pickup?.length === 2 && drop?.length === 2) {
        layer.addLayer(L.polyline([[pickup[1], pickup[0]], [drop[1], drop[0]]], { color, weight: 3, opacity: 0.45, dashArray: '6, 8' }));
      }
    }

    if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds), { padding: [35, 35], maxZoom: 15 });
    else if (bounds.length === 1) map.setView(bounds[0], 14);
  }, [rides]);

  return <div ref={containerRef} style={{ width: '100%', height: 340, borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border-color)' }} role="img" aria-label="Live map of active rides and driver locations" />;
}