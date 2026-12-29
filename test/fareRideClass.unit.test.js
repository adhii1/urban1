const test = require('node:test');
const assert = require('node:assert/strict');
const { estimateFare, calculateFinalFare, RIDE_CLASSES, normalizeRideClass } = require('../services/fareService');

const pickup = [77.5946, 12.9716];
const drop = [77.6412, 12.9352];

test('ride class catalog matches the customer contract', () => {
  assert.deepEqual(Object.keys(RIDE_CLASSES), ['GO', 'PREMIER', 'XL']);
  assert.equal(normalizeRideClass('premier'), 'PREMIER');
  assert.equal(normalizeRideClass('unknown'), 'GO');
  assert.equal(RIDE_CLASSES.GO.multiplier, 1);
  assert.ok(RIDE_CLASSES.PREMIER.multiplier > RIDE_CLASSES.GO.multiplier);
  assert.ok(RIDE_CLASSES.XL.multiplier > RIDE_CLASSES.PREMIER.multiplier);
});

test('class multiplier is part of the upfront estimate and fare details', async () => {
  const go = await estimateFare(pickup, drop, [], new Date('2026-06-01T10:00:00Z'), null, 'GO');
  const premier = await estimateFare(pickup, drop, [], new Date('2026-06-01T10:00:00Z'), null, 'PREMIER');
  const xl = await estimateFare(pickup, drop, [], new Date('2026-06-01T10:00:00Z'), null, 'XL');

  assert.equal(go.details.rideClass, 'GO');
  assert.equal(premier.details.rideClassName, 'Premier');
  assert.equal(xl.details.rideClassMultiplier, RIDE_CLASSES.XL.multiplier);
  assert.ok(premier.estimated > go.estimated);
  assert.ok(xl.estimated > premier.estimated);
  assert.ok(Math.abs(premier.estimated - Math.round(go.estimated * RIDE_CLASSES.PREMIER.multiplier)) <= 2);
  assert.ok(premier.breakdown.classCharge > 0);
});

test('final fare preserves the selected class multiplier', async () => {
  const estimate = await estimateFare(pickup, drop, [], new Date('2026-06-01T10:00:00Z'), null, 'XL');
  const finalFare = calculateFinalFare(estimate.details.distanceKm, estimate.details.durationMinutes, estimate, new Date('2026-06-01T10:30:00Z'));
  assert.equal(finalFare, estimate.estimated);

  const longer = calculateFinalFare(estimate.details.distanceKm * 1.5, estimate.details.durationMinutes, estimate, new Date('2026-06-01T10:30:00Z'));
  const goEstimate = await estimateFare(pickup, drop, [], new Date('2026-06-01T10:00:00Z'), null, 'GO');
  const goLonger = calculateFinalFare(goEstimate.details.distanceKm * 1.5, goEstimate.details.durationMinutes, goEstimate, new Date('2026-06-01T10:30:00Z'));
  assert.ok(longer > goLonger);
});