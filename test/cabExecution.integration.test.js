const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const User = require('../models/User');
const Driver = require('../models/Driver');
const RideRequest = require('../models/RideRequest');
const ShuttleSession = require('../models/ShuttleSession');
const lifecycle = require('../services/shuttleLifecycleService');
const { buildShuttleNavUrlFromSession } = require('../services/shuttleService');
const { registerDriverEvents } = require('../sockets/driverEvents');
const { schemas } = require('../validations/socketValidation');
let mongo;
const home = { address: 'Home', coordinates: [77.60, 12.97] };
const office = { address: 'Office', coordinates: [77.62, 12.98] };

test.before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
});
test.after(async () => { await mongoose.disconnect(); await mongo?.stop(); });
test.beforeEach(async () => { await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({}))); });

async function driverFixture() {
  const user = await User.create({ phone: '9000000200', password: 'x', role: 'Driver' });
  const driver = await Driver.create({ userId: user._id, name: 'Test driver', vehicleNumber: 'KA01AB1234', vehicleModel: 'Car', vehicleCapacity: 4, licenseNumber: 'KA1234', status: 'ACTIVE' });
  let connect;
  registerDriverEvents({ of: () => ({ on: (_event, handler) => { connect = handler; }, emit() {} }) });
  const handlers = new Map(); const emitted = [];
  connect({ id: String(user._id), userId: String(user._id), on: (event, handler) => handlers.set(event, handler), emit: (event, data) => emitted.push({ event, data }) });
  return { driver, async send(event, data) { emitted.length = 0; await handlers.get(event)(data); return emitted; } };
}

test('single cab requires reached, rejects wrong OTP, survives refresh, and completes once', async () => {
  const { driver, send } = await driverFixture();
  const customer = await User.create({ phone: '9000000201', password: 'x', role: 'Customer' });
  const ride = await RideRequest.create({ customerId: customer._id, acceptedDriverId: driver._id, pickupLocation: home, dropLocation: office, status: 'DRIVER_ARRIVING', otp: { code: '123456', expiresAt: new Date(Date.now() + 600000) }, fare: { estimated: 180, details: { distanceKm: 5, durationMinutes: 20 } } });
  const payload = { rideRequestId: String(ride._id) };
  let events = await send('ride:verify-otp', { ...payload, otp: '123456' });
  assert.match(events.find((item) => item.event.endsWith(':error')).data.message, /reached/i);
  events = await send('ride:arrive', payload);
  assert.ok(events.some((item) => item.event === 'ride:arrive:ack'));
  events = await send('driver:resume');
  assert.ok(events[0].data.activeRide.arrivedAt);
  assert.equal(events[0].data.activeRide.otp, undefined);
  events = await send('ride:verify-otp', { ...payload, otp: '654321' });
  assert.ok(events.some((item) => item.event === 'ride:verify-otp:error'));
  assert.equal((await RideRequest.findById(ride._id)).status, 'DRIVER_ARRIVING');
  events = await send('ride:verify-otp', { ...payload, otp: '123456' });
  assert.ok(events.some((item) => item.event === 'ride:verify-otp:ack'));
  assert.equal((await RideRequest.findById(ride._id)).status, 'IN_PROGRESS');
  events = await send('ride:complete', payload);
  assert.ok(events.some((item) => item.event === 'ride:complete:ack'));
  const completed = await RideRequest.findById(ride._id).lean();
  events = await send('ride:complete', payload);
  assert.ok(events.some((item) => item.event === 'ride:complete:error'));
  assert.equal((await RideRequest.findById(ride._id)).completedAt.getTime(), completed.completedAt.getTime());
});

test('shared cab visits each pickup with its own OTP before any drop; state is durable and owned', async () => {
  const { driver, send } = await driverFixture();
  const customers = await User.create([{ phone: '9000000201', password: 'x', role: 'Customer' }, { phone: '9000000202', password: 'x', role: 'Customer' }]);
  const rides = await RideRequest.create(customers.map((user, index) => ({ customerId: user._id, acceptedDriverId: driver._id, customerName: `Customer ${index + 1}`, pickupLocation: home, dropLocation: office, status: 'ACCEPTED', otp: { code: index ? '654321' : '123456', expiresAt: new Date(Date.now() + 600000) } })));
  const shuttle = await ShuttleSession.create({ driverId: driver._id, status: 'ACCEPTED', rideRequestIds: rides.map((ride) => ride._id), totalRides: 2, sequence: ['PICKUP', 'DROP'].flatMap((type, phase) => rides.map((ride, index) => ({ type, rideRequestId: ride._id, location: phase ? office : home, customerName: ride.customerName, sequenceOrder: phase * 2 + index + 1 }))) });
  await RideRequest.updateMany({}, { $set: { shuttleSessionId: shuttle._id } });
  const args = (index) => ({ driverId: driver._id, shuttleSessionId: shuttle._id, rideRequestId: rides[index]._id });
  assert.ok(buildShuttleNavUrlFromSession(shuttle).includes('destination=12.97,77.6'));
  await assert.rejects(lifecycle.arriveAtPickup(args(1)), /current customer pickup/i);
  await assert.rejects(lifecycle.verifyPassengerPickup({ ...args(0), otp: '123456' }), /reached/i);
  await assert.rejects(lifecycle.arriveAtPickup({ ...args(0), driverId: new mongoose.Types.ObjectId() }), /not assigned/i);
  await lifecycle.arriveAtPickup(args(0));
  const restored = await send('driver:resume');
  assert.ok(restored[0].data.activeShuttle.sequence[0].arrivedAt);
  await assert.rejects(lifecycle.verifyPassengerPickup({ ...args(0), otp: '654321' }), /invalid/i);
  await lifecycle.verifyPassengerPickup({ ...args(0), otp: '123456' });
  await assert.rejects(lifecycle.completePassengerDrop(args(0)), /current customer pickup/i);
  assert.equal((await RideRequest.findById(rides[1]._id)).passengerLifecycle, 'PENDING');
  await lifecycle.arriveAtPickup(args(1));
  await lifecycle.verifyPassengerPickup({ ...args(1), otp: '654321' });
  assert.ok(buildShuttleNavUrlFromSession(await ShuttleSession.findById(shuttle._id)).includes('destination=12.98,77.62'));
  await lifecycle.completePassengerDrop(args(0));
  const result = await lifecycle.completePassengerDrop(args(1));
  assert.equal(result.allDropped, true);
  assert.equal(result.shuttleSession.status, 'COMPLETED');
  assert.equal(await RideRequest.countDocuments({ status: 'COMPLETED', passengerLifecycle: 'DROPPED' }), 2);
});

test('unsupported cab preferences fail validation rather than promising unavailable services', () => {
  for (const key of ['womenDriver', 'extraLuggage', 'wheelchairAccess']) {
    assert.ok(schemas.rideRequest.validate({ pickup: home, drop: office, pickupIntent: 'IMMEDIATE', preferences: { [key]: true } }).error);
    assert.equal(schemas.rideRequest.validate({ pickup: home, drop: office, pickupIntent: 'IMMEDIATE', preferences: { [key]: false } }).error, undefined);
  }
});
