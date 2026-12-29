/** Guided trip execution. Server state determines the next customer and action. */
document.addEventListener('DOMContentLoaded', () => {
    const map = new TorqqMapComponent('currentTripMapCanvas');
    const byId = (id) => document.getElementById(id);
    const button = byId('actionTripBtn');
    let trip;
    let target;
    let phase = 'pickup';
    const pending = (rider) => ['ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'OTP_VERIFIED', 'PENDING'].includes(rider.lifecycle || rider.status);
    const onboard = (rider) => ['BOARDED', 'RIDE_STARTED', 'DROPPING_OFF', 'IN_PROGRESS'].includes(rider.lifecycle || rider.status);
    const address = (location) => typeof location === 'string' ? location : location?.address || location?.stopName || 'Location unavailable';
    const coords = (location) => {
        const pair = location?.coordinates || location?.location?.coordinates;
        return pair?.length === 2 ? { latitude: pair[1], longitude: pair[0] } : null;
    };
    function render(value) {
        if (!value) return;
        trip = value;
        sessionStorage.setItem('activeTrip', JSON.stringify(trip));
        const riders = [...(trip.passengers || [])].sort((a, b) => (a.pickupOrder || 0) - (b.pickupOrder || 0));
        const next = riders.find(pending) || riders.find(onboard);
        phase = riders.some(pending) ? 'pickup' : 'drop';
        target = coords(phase === 'pickup' ? next?.pickupLocation : next?.dropLocation);
        byId('bookingIdDisplay').textContent = `Booking ID: ${trip.id}`;
        byId('customerName').textContent = next ? window.UTILS.riderName(next, 'Customer') : 'All stops resolved';
        byId('customerPhone').textContent = next ? window.UTILS.riderPhone(next) || 'Phone unavailable' : '';
        byId('pickupAddress').textContent = address(next?.pickup || next?.pickupLocation);
        byId('destinationAddress').textContent = address(next?.drop || next?.dropLocation);
        byId('tripStatusBadge').textContent = !next ? 'ALL STOPS RESOLVED' : phase === 'pickup' ? 'CUSTOMER PICKUP' : 'CUSTOMER DROP-OFF';
        const active = ['IN_PROGRESS', 'STARTED', 'TRIP_STARTED'].includes(trip.status);
        button.textContent = !active ? 'Start pickup route' : next ? 'Use customer action below' : 'Complete Trip';
        button.disabled = active && Boolean(next);
        byId('navigateBtn').disabled = !target;
        byId('navigateBtn').textContent = `Navigate to next ${phase}`;
        byId('callCustomerBtn').onclick = () => {
            const phone = window.UTILS.riderPhone(next);
            if (phone) window.location.href = `tel:${phone.replace(/[^\d+]/g, '')}`;
        };
        const position = GPSService.getCurrentPosition();
        if (position && target) map.updatePositions(position, target, phase);
        if (trip.status === 'COMPLETED') {
            sessionStorage.removeItem('activeTrip');
            window.location.href = 'dashboard.html';
        }
    }
    window.STATE.subscribe('currentTrip', render);
    button.onclick = async () => {
        if (!trip) return;
        button.disabled = true;
        try {
            await window.TRIP_API.updateTripStatus(trip.id, button.textContent === 'Complete Trip' ? 'COMPLETED' : 'STARTED');
        } catch (error) {
            window.UTILS.showToast(error.message, 'error');
            render(trip);
        }
    };
    byId('navigateBtn').onclick = () => {
        if (target) window.open(`https://www.google.com/maps/dir/?api=1&destination=${target.latitude},${target.longitude}&travelmode=driving`, '_blank', 'noopener');
    };
    // Simulator coordinates must never represent a live customer pickup.
    const simulator = byId('simulatorToggle');
    if (simulator) {
        simulator.checked = false;
        simulator.closest('.glass-card')?.setAttribute('hidden', '');
    }
    GPSService.setSimulatorActive(false);
    GPSService.onLocationUpdate((position) => {
        if (target) map.updatePositions(position, target, phase);
    });
    const cancel = byId('cancelTripBtn');
    if (cancel) { cancel.disabled = true; cancel.title = 'Contact operations to cancel an assigned commute.'; }
    // Always recover from the API; session storage only selects the trip identity.
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem('activeTrip') || 'null'); } catch {}
    window.TRIP_API.getTrips('today').then(({ trips }) => {
        const selected = trips.find((item) => item.id === saved?.id && item.status !== 'COMPLETED')
            || trips.find((item) => ['IN_PROGRESS', 'STARTED'].includes(item.status))
            || trips.find((item) => ['SCHEDULED', 'ACCEPTED'].includes(item.status));
        if (selected) window.STATE.setState('currentTrip', selected);
        else window.location.href = 'dashboard.html';
    }).catch((error) => window.UTILS.showToast(error.message, 'error'));
});
