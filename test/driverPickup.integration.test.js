const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('./helpers/db');
const User = require('../models/User');
const Customer = require('../models/Customer');
const Driver = require('../models/Driver');
const Trip = require('../models/Trip');
require('../models/Subscription');
const { updateManifestStatus } = require('../controllers/driverController');
const { toTripView } = require('../utils/tripView');

test.before(db.connect);
test.after(db.disconnect);
test.beforeEach(db.resetData);

test('each commute rider must be reached and give their own OTP before boarding', async () => {
  const driverUser = await User.create({ phone: '9000000002', password: 'x', role: 'Driver', status: 'ACTIVE' });
  const driver = await Driver.create({ userId: driverUser._id, name: 'Driver', vehicleNumber: 'KA01AB1234', vehicleModel: 'Car', vehicleCapacity: 4, licenseNumber: 'KA1234', status: 'ACTIVE' });
  const customers = [];
  for (const phone of ['9000000003', '9000000004']) {
    const user = await User.create({ phone, password: 'x', role: 'Customer', status: 'ACTIVE' });
    customers.push(await Customer.create({ userId: user._id, name: `Rider ${phone.slice(-1)}` }));
  }
  const trip = await Trip.create({ driverId: driver._id, serviceDate: new Date(), pickupTime: '08:00', status: 'IN_PROGRESS', passengers: [
    { customerId: customers[0]._id, otp: { code: '123456' }, status: 'ASSIGNED' },
    { customerId: customers[1]._id, otp: { code: '654321' }, status: 'ASSIGNED' },
  ] });
  const response = () => ({ status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
  async function action(customerId, name, otp) {
    const res = response(); let error;
    await updateManifestStatus({ user: { id: driverUser._id }, params: { id: String(trip._id), customerId: String(customerId), action: name }, body: otp ? { otp } : {} }, res, (reason) => { error = reason; });
    return { res, error };
  }
  assert.match((await action(customers[0]._id, 'board')).error.message, /cannot be marked/i);
  assert.equal((await action(customers[0]._id, 'arrive')).error, undefined);
  assert.match((await action(customers[0]._id, 'verify-otp', '654321')).error.message, /incorrect otp/i);
  assert.equal((await action(customers[0]._id, 'verify-otp', '123456')).error, undefined);
  assert.equal((await action(customers[0]._id, 'board')).error, undefined);
  assert.match((await action(customers[1]._id, 'board')).error.message, /cannot be marked/i);
  const updated = await Trip.findById(trip._id).lean();
  assert.equal(updated.passengers[0].status, 'RIDE_STARTED');
  assert.equal(updated.passengers[1].status, 'ASSIGNED');
  assert.equal(toTripView(updated, { viewer: 'driver' }).passengers[0].otp.code, undefined);
  assert.equal(toTripView(updated, { viewer: 'customer', customerId: customers[1]._id }).myEntry.otp.code, '654321');
});

test('commute arrival is sequential, completion cannot skip riders, and mutations hide OTPs', async () => {
  const { startTrip, completeTrip, updateTripStatus } = require('../controllers/driverController');
  const driverUser = await User.create({ phone: '9000000012', password: 'x', role: 'Driver' });
  const driver = await Driver.create({ userId: driverUser._id, name: 'Driver', vehicleNumber: 'KA01CD1234', vehicleModel: 'Car', vehicleCapacity: 4, licenseNumber: 'KA2345', status: 'ACTIVE' });
  const customers = [];
  for (const phone of ['9000000013', '9000000014']) {
    const user = await User.create({ phone, password: 'x', role: 'Customer' });
    customers.push(await Customer.create({ userId: user._id, name: phone }));
  }
  const trip = await Trip.create({ driverId: driver._id, serviceDate: new Date(), pickupTime: '08:00', passengers: customers.map((customer, index) => ({ customerId: customer._id, otp: { code: index ? '654321' : '123456' }, pickupOrder: index + 1 })) });
  async function call(handler, { action, customerId, body = {} } = {}) {
    let error; const res = { status() { return this; }, json(body) { this.body = body; return this; } };
    await handler({ user: { id: driverUser._id }, params: { id: String(trip._id), customerId: String(customerId), action }, body }, res, (err) => { error = err; });
    return { error, data: res.body?.data };
  }
  const started = await call(startTrip);
  assert.equal(started.error, undefined);
  assert.equal(started.data.passengers[0].otp.code, undefined);
  assert.match((await call(completeTrip)).error.message, /resolve every pickup/i);
  assert.match((await call(updateManifestStatus, { action: 'arrive', customerId: customers[1]._id })).error.message, /current customer pickup/i);
  assert.equal((await call(updateTripStatus, { body: { tripId: String(trip._id), status: 'ARRIVED' } })).error, undefined);
  let saved = await Trip.findById(trip._id).lean();
  assert.deepEqual(saved.passengers.map((entry) => entry.status), ['DRIVER_ARRIVED', 'ASSIGNED']);
  assert.equal((await call(updateManifestStatus, { action: 'verify-otp', customerId: customers[0]._id, body: { otp: '123456' } })).error, undefined);
  assert.equal((await call(updateManifestStatus, { action: 'board', customerId: customers[0]._id })).error, undefined);
  assert.match((await call(updateManifestStatus, { action: 'drop', customerId: customers[0]._id })).error.message, /current customer pickup/i);
  assert.match((await call(updateManifestStatus, { action: 'no-show', customerId: customers[1]._id })).error.message, /cannot be marked/i);
  await call(updateManifestStatus, { action: 'arrive', customerId: customers[1]._id });
  await call(updateManifestStatus, { action: 'no-show', customerId: customers[1]._id });
  assert.equal((await call(updateManifestStatus, { action: 'drop', customerId: customers[0]._id })).error, undefined);
  assert.equal((await call(completeTrip)).error, undefined);
  saved = await Trip.findById(trip._id).lean();
  assert.deepEqual(saved.passengers.map((entry) => entry.status), ['COMPLETED', 'NO_SHOW']);
  assert.equal(saved.status, 'COMPLETED');
});
