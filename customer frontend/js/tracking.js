/**
 * TORQQ Shared Mobility - Customer Live GPS Tracking Module
 */

document.addEventListener('DOMContentLoaded', () => {
    const mapElement = document.getElementById('customerMapCanvas');
    const btnSos = document.getElementById('btn-sos-floating');
    const btnChat = document.getElementById('btn-chat-driver');
    const btnShare = document.getElementById('btnShareTrip');
    const btnCancel = document.getElementById('btnCancelRide');

    // Real OpenStreetMap + OSRM road route. The canvas preview was only an
    // animation and never represented the driver's actual position.
    let liveMap = null;
    let driverMarker = null;
    let tripLayer = null;
    let driverLayer = null;
    const routeKeys = {};
    let latestDriverPosition = null;
    const staticMarkers = [];

    function markerIcon(color, label, square) {
        return L.divIcon({
            className: '',
            html: `<span style="display:grid;place-items:center;width:30px;height:30px;border-radius:${square ? 7 : 15}px;background:${color};border:3px solid #fff;box-shadow:0 2px 9px rgba(0,0,0,.28);color:#fff;font:800 12px system-ui">${label}</span>`,
            iconSize: [30, 30],
            iconAnchor: [15, 15],
        });
    }

    function driverIcon() {
        return L.divIcon({
            className: '',
            html: '<span style="display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:#111;border:3px solid #fff;box-shadow:0 3px 14px rgba(0,0,0,.35);color:#fff;font-size:19px">◆</span>',
            iconSize: [40, 40],
            iconAnchor: [20, 20],
        });
    }

    function initLiveMap() {
        if (!mapElement || typeof L === 'undefined') return;
        liveMap = L.map(mapElement, { zoomControl: true, attributionControl: true }).setView([12.9716, 77.5946], 12);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors',
            maxZoom: 19,
        }).addTo(liveMap);
        setTimeout(() => liveMap.invalidateSize(), 120);
    }

    function drawRoute(points, color, weight, kind) {
        if (!liveMap || points.length < 2) return;
        const key = JSON.stringify(points);
        if (routeKeys[kind] === key) return;
        routeKeys[kind] = key;
        const isDriverRoute = kind === 'driver';
        const remove = () => {
            const layer = isDriverRoute ? driverLayer : tripLayer;
            if (layer) liveMap.removeLayer(layer);
        };
        const draw = (latlngs, options) => {
            remove();
            const layer = L.polyline(latlngs, options).addTo(liveMap);
            if (isDriverRoute) driverLayer = layer; else tripLayer = layer;
        };
        draw(points.map(([lng, lat]) => [lat, lng]), { color, weight, opacity: 0.55, dashArray: isDriverRoute ? undefined : '8, 8' });
        const coordinates = points.map(([lng, lat]) => `${lng},${lat}`).join(';');
        fetch(`https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=full&geometries=geojson`)
            .then((response) => response.ok ? response.json() : null)
            .then((payload) => {
                const geometry = payload?.routes?.[0]?.geometry?.coordinates;
                if (!geometry || !liveMap) return;
                draw(geometry.map(([lng, lat]) => [lat, lng]), { color, weight, opacity: 0.85 });
            })
            .catch(() => { /* straight line remains */ });
    }

    function renderLiveMap(ride) {
        if (!liveMap || !ride) return;
        staticMarkers.forEach((marker) => liveMap.removeLayer(marker));
        staticMarkers.length = 0;
        const bounds = [];
        const pickup = ride.pickupLocation?.coordinates;
        const drop = ride.dropLocation?.coordinates;
        const driver = latestDriverPosition || ride.acceptedDriverId?.currentLocation?.coordinates;
        const inProgress = ride.status === 'IN_PROGRESS';

        if (pickup?.length === 2) {
            staticMarkers.push(L.marker([pickup[1], pickup[0]], { icon: markerIcon('#197a54', 'A') }).addTo(liveMap));
            bounds.push([pickup[1], pickup[0]]);
        }
        if (drop?.length === 2) {
            staticMarkers.push(L.marker([drop[1], drop[0]], { icon: markerIcon('#111', 'B', true) }).addTo(liveMap));
            bounds.push([drop[1], drop[0]]);
        }
        if (driver?.length === 2) {
            if (!driverMarker) driverMarker = L.marker([driver[1], driver[0]], { icon: driverIcon(), zIndexOffset: 1000 }).addTo(liveMap);
            else driverMarker.setLatLng([driver[1], driver[0]]);
            bounds.push([driver[1], driver[0]]);
        }
        if (pickup?.length === 2 && drop?.length === 2) drawRoute([pickup, drop], '#111', 3, 'trip');
        if (driver?.length === 2 && (inProgress ? drop : pickup)?.length === 2) {
            drawRoute([driver, inProgress ? drop : pickup], inProgress ? '#197a54' : '#111', 5, 'driver');
        }
        if (bounds.length > 1) liveMap.fitBounds(L.latLngBounds(bounds), { padding: [45, 45], maxZoom: 16 });
        else if (bounds.length === 1) liveMap.setView(bounds[0], 15);
    }

    initLiveMap();

    if (window.RIDE_SOCKET) {
        RIDE_SOCKET.on('driver:location:update', (data) => {
            if (!data?.coordinates || data.coordinates.length !== 2) return;
            latestDriverPosition = data.coordinates;
            if (activeRide) {
                activeRide.acceptedDriverId = {
                    ...(activeRide.acceptedDriverId || {}),
                    currentLocation: { coordinates: data.coordinates },
                };
                renderLiveMap(activeRide);
                const routeEl = document.getElementById('liveRouteText');
                if (routeEl && data.etaMinutes) {
                    routeEl.textContent = `${data.etaType === 'drop' ? 'Destination' : 'Pickup'} · about ${data.etaMinutes} min${data.distanceKm != null ? ` · ${data.distanceKm} km` : ''}`;
                }
            }
        });
        RIDE_SOCKET.on('ride:accepted', loadActiveRide);
        RIDE_SOCKET.on('ride:driver-arriving', loadActiveRide);
        RIDE_SOCKET.on('ride:driver-arrived', loadActiveRide);
        RIDE_SOCKET.on('ride:started', loadActiveRide);
        RIDE_SOCKET.on('ride:completed', loadActiveRide);
        RIDE_SOCKET.on('ride:cancelled', loadActiveRide);
        RIDE_SOCKET.connect();
    }
    if (btnSos) {
        // Was firing a fake, unwired SOS that only logged to the console and
        // showed a canned toast — no dispatch center or emergency contact was
        // ever actually notified. This now calls the real
        // POST /customer/subscriptions/:id/sos endpoint against the
        // customer's active subscription, same as the SOS panel in the
        // Next.js customer app.
        btnSos.addEventListener('click', async () => {
            if (!confirm('EMERGENCY SOS ALERT:\nAre you sure you want to alert the emergency dispatch team immediately?')) return;

            const fail = (msg) => {
                if (typeof UIComponents !== 'undefined') UIComponents.showToast(msg, 'error', 6000);
            };

            if (typeof CUSTOMER_API === 'undefined') { fail('Emergency alert is unavailable right now.'); return; }

            try {
                const send = (coordinates) => {
                    const request = activeRide?._id
                        ? CUSTOMER_API.request(`/rides/${activeRide._id}/sos`, {
                            method: 'POST',
                            body: JSON.stringify(coordinates ? { coordinates } : {}),
                        })
                        : CUSTOMER_API.getSubscription().then((subRes) => {
                            const subscriptionId = subRes?.data?._id;
                            if (!subscriptionId) throw new Error('No active ride or subscription found to attach this SOS alert to.');
                            return CUSTOMER_API.triggerSos(subscriptionId, coordinates);
                        });
                    return request
                        .then((res) => {
                            if (typeof UIComponents !== 'undefined') {
                                UIComponents.showToast(`🚨 ${res.message || 'Emergency dispatch center alerted. Stand by.'}`, 'error', 6000);
                            }
                        })
                        .catch((error) => fail(error.message || 'Could not send the SOS alert.'));
                };

                if (typeof navigator !== 'undefined' && navigator.geolocation) {
                    navigator.geolocation.getCurrentPosition(
                        (pos) => send([pos.coords.longitude, pos.coords.latitude]),
                        () => send(undefined),
                        { timeout: 4000 }
                    );
                } else {
                    send(undefined);
                }
            } catch (error) {
                fail(error.message || 'Could not send the SOS alert.');
            }
        });
    }

    // ── the live ride ───────────────────────────────────────────────────────
    // Everything below reads GET /rides/active. The bottom sheet used to hardcode
    // a driver name, plate, ETA and a booking id, so it described the same ride to
    // every customer and "Cancel Ride" cancelled a fixture that does not exist.

    let activeRide = null;

    const esc = (v) => String(v ?? '').replace(/[&<>'"]/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    })[c]);

    function initialsAvatar(name, size = 96) {
        const label = String(name || '').trim();
        const initials = label
            ? label.split(/\s+/).slice(0, 2).map(p => p[0].toUpperCase()).join('')
            : '?';
        let hash = 0;
        for (let i = 0; i < label.length; i += 1) hash = (hash * 31 + label.charCodeAt(i)) % 360;
        const hue = label ? hash : 215;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`
            + `<rect width="${size}" height="${size}" rx="${size / 2}" fill="hsl(${hue} 65% 92%)"/>`
            + `<text x="50%" y="50%" dy="0.35em" text-anchor="middle" font-family="Poppins, sans-serif"`
            + ` font-size="${size * 0.4}" font-weight="700" fill="hsl(${hue} 55% 32%)">${initials}</text></svg>`;
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }

    const STATUS_TEXT = {
        PENDING: 'Finding a driver…',
        SCHEDULED: 'Scheduled — a driver is assigned closer to pickup',
        ACCEPTED: 'Driver assigned',
        RESERVED: 'Reserved in a shared bundle',
        DRIVER_ARRIVING: 'Your driver is on the way',
        IN_PROGRESS: 'Ride in progress',
    };

    function renderBoardingCode(ride) {
        const slot = document.getElementById('liveBoardingCode');
        if (!slot) return;

        const code = ride?.otp?.code;
        if (!ride || ride.status === 'IN_PROGRESS' && ride.otp?.verified) {
            slot.innerHTML = ride?.otp?.verified
                ? '<div style="margin-top:12px; font-size:12px; font-weight:600; color:#16a34a;">✅ Boarding confirmed by your driver</div>'
                : '';
            return;
        }
        if (!code) {
            slot.innerHTML = '<div style="margin-top:12px; font-size:11px; color:var(--clr-text-light,#64748b);">Your boarding code appears once a driver is assigned.</div>';
            return;
        }

        const digits = String(code).split('');
        slot.innerHTML = `
            <div style="margin-top:12px; padding:12px; border-radius:10px; background:rgba(22,193,93,.08); border:1px solid rgba(22,193,93,.28);">
                <div style="font-size:10px; font-weight:700; color:#16a34a; text-transform:uppercase; letter-spacing:.4px;">Your boarding code</div>
                <div role="group" aria-label="Boarding code ${esc(digits.join(' '))}" style="display:flex; gap:6px; margin-top:8px; flex-wrap:wrap;">
                    ${digits.map(d => `<span aria-hidden="true" style="min-width:28px; height:34px; display:flex; align-items:center; justify-content:center; background:#fff; border:1px solid rgba(15,23,42,.12); border-radius:8px; font-size:16px; font-weight:800; font-variant-numeric:tabular-nums; color:#0f172a;">${esc(d)}</span>`).join('')}
                </div>
                <div style="font-size:10px; color:var(--clr-text-light,#64748b); margin-top:6px;">Show it to your driver at pickup.</div>
            </div>`;
    }

    function renderRide(ride) {
        activeRide = ride;
        renderLiveMap(ride);

        const statusEl = document.getElementById('liveStatusText');
        const routeEl = document.getElementById('liveRouteText');
        const plateEl = document.getElementById('liveVehiclePlate');
        const nameEl = document.getElementById('liveDriverName');
        const modelEl = document.getElementById('liveVehicleModel');
        const avatarEl = document.getElementById('liveDriverAvatar');
        const callEl = document.getElementById('btn-call-driver');

        if (!ride) {
            if (statusEl) statusEl.textContent = 'No ride in progress';
            if (routeEl) routeEl.textContent = 'Book a ride to track it here.';
            if (plateEl) plateEl.textContent = '—';
            if (nameEl) nameEl.textContent = 'No driver assigned';
            if (modelEl) modelEl.textContent = '';
            if (avatarEl) avatarEl.src = initialsAvatar('', 96);
            if (callEl) { callEl.hidden = true; callEl.style.display = 'none'; }
            renderBoardingCode(null);
            if (btnCancel) btnCancel.disabled = true;
            return;
        }

        const driver = ride.acceptedDriverId || {};

        if (statusEl) statusEl.textContent = STATUS_TEXT[ride.status] || ride.status;
        if (routeEl) {
            routeEl.textContent = `${ride.pickupLocation?.address || '—'} → ${ride.dropLocation?.address || '—'}`;
        }
        if (plateEl) plateEl.textContent = driver.vehicleNumber || '—';
        if (nameEl) nameEl.textContent = driver.name || 'Driver being assigned';
        if (modelEl) modelEl.textContent = driver.vehicleModel || '';
        if (avatarEl) {
            avatarEl.src = initialsAvatar(driver.name, 96);
            avatarEl.alt = driver.name ? `${driver.name} avatar` : '';
        }

        const phone = ride.driverPhone || driver.phone;
        if (callEl) {
            if (phone) {
                callEl.href = `tel:${String(phone).replace(/[^\d+]/g, '')}`;
                callEl.hidden = false;
                callEl.style.display = 'inline-flex';
            } else {
                callEl.hidden = true;
                callEl.style.display = 'none';
            }
        }

        renderBoardingCode(ride);
        if (btnCancel) {
            btnCancel.disabled = !['PENDING', 'SCHEDULED', 'ACCEPTED', 'DRIVER_ARRIVING'].includes(ride.status);
        }
    }

    async function loadActiveRide() {
        if (typeof CUSTOMER_API === 'undefined') return;
        try {
            const payload = await CUSTOMER_API.getActiveRide();
            renderRide(payload?.data || null);
        } catch (error) {
            console.error('[tracking] Failed to load the active ride:', error);
            renderRide(null);
        }
    }

    loadActiveRide();
    setInterval(loadActiveRide, 15000);

    if (btnChat && typeof UIComponents !== 'undefined') {
        btnChat.addEventListener('click', () => {
            const name = activeRide?.acceptedDriverId?.name;
            UIComponents.showToast(
                name ? `Messaging is not available yet — call ${name} instead.` : 'No driver is assigned to message yet.',
                'info'
            );
        });
    }

    if (btnShare && typeof UIComponents !== 'undefined') {
        btnShare.addEventListener('click', () => {
            navigator.clipboard.writeText(window.location.href);
            UIComponents.showToast('🔗 Live trip tracking link copied to clipboard!', 'success');
        });
    }

    if (btnCancel) {
        btnCancel.addEventListener('click', async () => {
            if (!activeRide) return;
            if (!confirm('Cancel this ride? A cancellation fee may apply once a driver has been assigned.')) return;

            try {
                // Cancels the ride actually in progress. This used to post a
                // hardcoded booking id, so it could never cancel anything real.
                const result = await CUSTOMER_API.cancelRide(activeRide._id, 'Cancelled from live tracking');
                UIComponents?.showToast?.(result.message || 'Ride cancelled.', 'info');
                setTimeout(() => { window.location.href = 'dashboard.html'; }, 1200);
            } catch (error) {
                UIComponents?.showToast?.(error.message || 'Could not cancel the ride.', 'error');
            }
        });
    }
});
