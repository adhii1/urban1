const { ValidationError } = require('../utils/AppError');

const waiting = (entry) => ['ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'OTP_VERIFIED', 'PENDING'].includes(entry.status);
const onboard = (entry) => ['RIDE_STARTED', 'DROPPING_OFF', 'BOARDED'].includes(entry.status);
const ridersFor = (trip) => trip.passengers?.length ? trip.passengers : trip.manifest || [];
const orderFor = (entry, index, phase) => (phase === 'DROP' ? entry.dropStop?.sequenceOrder : entry.pickupStop?.sequenceOrder) ?? entry.pickupOrder ?? index + 1;

function nextRider(trip) {
  const riders = ridersFor(trip);
  const phase = riders.some(waiting) ? 'PICKUP' : 'DROP';
  return riders.map((entry, index) => ({ entry, order: orderFor(entry, index, phase) }))
    .filter(({ entry }) => phase === 'PICKUP' ? waiting(entry) : onboard(entry))
    .sort((a, b) => a.order - b.order)[0]?.entry;
}

function assertNextRider(trip, entry) {
  if (nextRider(trip) !== entry) throw new ValidationError('Finish the current customer pickup before continuing to the next stop.');
}

function finishTrip(trip) {
  if (trip.status !== 'IN_PROGRESS') throw new ValidationError('Trip can only be completed from IN_PROGRESS status.');
  if (ridersFor(trip).some((entry) => !['COMPLETED', 'DROPPED', 'NO_SHOW'].includes(entry.status))) {
    throw new ValidationError('Resolve every pickup and drop off all boarded passengers before completing the trip.');
  }
  trip.status = 'COMPLETED';
  trip.completedAt = new Date();
}

module.exports = { nextRider, assertNextRider, finishTrip };
