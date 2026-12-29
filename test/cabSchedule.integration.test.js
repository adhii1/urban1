const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('./helpers/db');
const User = require('../models/User');
const Customer = require('../models/Customer');
const Driver = require('../models/Driver');
const RideRequest = require('../models/RideRequest');
const { scheduleRides, getActiveRide } = require('../controllers/rideController');
const { registerDriverEvents } = require('../sockets/driverEvents');

test.before(db.connect);
test.after(db.disconnect);
test.beforeEach(db.resetData);

const home = { address: 'Home', coordinates: [77.60, 12.97] };
const office = { address: 'Office', coordinates: [77.62, 12.98] };

async function call(body) {
  const user = await User.create({ phone: '9000000088', password: 'x', role: 'Customer', status: 'ACTIVE' });
  await Customer.create({ userId: user._id, name: 'Cab customer' });
  const req = { user: { id: user._id, phone: user.phone }, body };
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  let error;
  await scheduleRides(req, response, (reason) => { error = reason; });
  return { user, response, error };
}

test('multiple cab dates and return journeys persist as separate scheduled rides', async () => {
  const first = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const second = new Date(Date.now() + 48 * 60 * 60 * 1000);
  const slots = [first, second].map((date) => ({ pickupAt: date.toISOString(), returnAt: new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString() }));
  const { user, response, error } = await call({ pickup: home, drop: office, stops: [], slots, preferences: { paymentIntent: 'ON_RIDE' } });
  assert.equal(error, undefined);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.data.count, 4);
  const rides = await RideRequest.find({ customerId: user._id }).sort({ scheduledPickupAt: 1 }).lean();
  assert.equal(rides.length, 4);
  assert.equal(new Set(rides.map((ride) => ride.scheduleGroupId)).size, 1);
  assert.deepEqual(rides.map((ride) => ride.pickupLocation.address), ['Home', 'Office', 'Home', 'Office']);
  assert.ok(rides.every((ride) => ride.status === 'SCHEDULED' && ride.pickupIntent === 'SCHEDULED' && ride.fare.estimated > 0));
});

test('invalid return ordering does not create partial cab reservations', async () => {
  const first = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { error } = await call({ pickup: home, drop: office, stops: [], slots: [{ pickupAt: first.toISOString(), returnAt: new Date(first.getTime() - 1000).toISOString() }] });
  assert.match(error.message, /Return pickup/);
  assert.equal(await RideRequest.countDocuments(), 0);
});

test('a later scheduled booking does not hide an active cab', async () => {
  const user = await User.create({ phone: '9000000089', password: 'x', role: 'Customer', status: 'ACTIVE' });
  const live = await RideRequest.create({ customerId: user._id, pickupLocation: home, dropLocation: office, status: 'DRIVER_ARRIVING', pickupIntent: 'IMMEDIATE' });
  await RideRequest.create({ customerId: user._id, pickupLocation: home, dropLocation: office, status: 'SCHEDULED', pickupIntent: 'SCHEDULED', scheduledPickupAt: new Date(Date.now() + 86400000) });
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  let error;
  await getActiveRide({ user: { id: user._id } }, response, (reason) => { error = reason; });
  assert.equal(error, undefined);
  assert.equal(response.body.data._id.toString(), live._id.toString());
});

test('driver reconnect keeps a long-running cab active and unavailable for new offers', async () => {
  const driverUser = await User.create({ phone: '9000000090', password: 'x', role: 'Driver', status: 'ACTIVE' });
  const customer = await User.create({ phone: '9000000091', password: 'x', role: 'Customer', status: 'ACTIVE' });
  const driver = await Driver.create({ userId: driverUser._id, name: 'Cab driver', vehicleNumber: 'KA01AB1234', vehicleModel: 'Car', vehicleCapacity: 4, licenseNumber: 'KA1234', status: 'ACTIVE', isAvailable: true });
  const ride = await RideRequest.create({ customerId: customer._id, pickupLocation: home, dropLocation: office, acceptedDriverId: driver._id, status: 'IN_PROGRESS', pickupIntent: 'IMMEDIATE', pickupAt: new Date(Date.now() - 20 * 60 * 1000) });
  await RideRequest.collection.updateOne({ _id: ride._id }, { $set: { updatedAt: new Date(Date.now() - 20 * 60 * 1000) } });

  let connect;
  registerDriverEvents({ of: () => ({ on: (_event, handler) => { connect = handler; }, emit: () => {} }) });
  const handlers = new Map();
  const emitted = [];
  connect({ id: 'cab-reconnect', userId: String(driverUser._id), on: (event, handler) => handlers.set(event, handler), emit: (event, data) => emitted.push({ event, data }) });
  await handlers.get('driver:online')({ latitude: 12.97, longitude: 77.60 });

  assert.ok(emitted.some(({ event, data }) => event === 'driver:online:ack' && data.success));
  assert.equal((await RideRequest.findById(ride._id)).status, 'IN_PROGRESS');
  const refreshedDriver = await Driver.findById(driver._id).lean();
  assert.equal(refreshedDriver.isOnline, true);
  assert.equal(refreshedDriver.isAvailable, false);
});

test('completing a cab records the collectable fare with the completed status', async () => {
  const driverUser = await User.create({ phone: '9000000092', password: 'x', role: 'Driver', status: 'ACTIVE' });
  const customer = await User.create({ phone: '9000000093', password: 'x', role: 'Customer', status: 'ACTIVE' });
  const driver = await Driver.create({ userId: driverUser._id, name: 'Cab driver', vehicleNumber: 'KA01AB5678', vehicleModel: 'Car', vehicleCapacity: 4, licenseNumber: 'KA5678', status: 'ACTIVE', isAvailable: false });
  const ride = await RideRequest.create({
    customerId: customer._id,
    pickupLocation: home,
    dropLocation: office,
    acceptedDriverId: driver._id,
    status: 'IN_PROGRESS',
    pickupIntent: 'IMMEDIATE',
    pickupAt: new Date(Date.now() - 20 * 60 * 1000),
    fare: { estimated: 180, details: { distanceKm: 5, durationMinutes: 20 } },
  });

  let connect;
  registerDriverEvents({ of: () => ({ on: (_event, handler) => { connect = handler; }, emit: () => {} }) });
  const handlers = new Map();
  const emitted = [];
  connect({ id: 'cab-complete', userId: String(driverUser._id), on: (event, handler) => handlers.set(event, handler), emit: (event, data) => emitted.push({ event, data }) });
  await handlers.get('ride:complete')({ rideRequestId: String(ride._id) });

  const completed = await RideRequest.findById(ride._id).lean();
  assert.equal(completed.status, 'COMPLETED');
  assert.equal(completed.fare.final, 180);
  assert.ok(completed.completedAt instanceof Date);
  assert.ok(emitted.some(({ event, data }) => event === 'ride:complete:ack' && data.success));
  assert.equal((await Driver.findById(driver._id).lean()).isAvailable, true);
});
