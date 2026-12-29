const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('./helpers/db');
const User = require('../models/User');
const Customer = require('../models/Customer');
const Plan = require('../models/Plan');
const Subscription = require('../models/Subscription');
const RideRequest = require('../models/RideRequest');
const subscriptionService = require('../services/subscriptionService');
const { scheduleRide } = require('../controllers/flexyPassController');

test.before(db.connect);
test.after(db.disconnect);
test.beforeEach(db.resetData);

async function seed() {
  const user = await User.create({ phone: '9000000003', password: 'x', role: 'Customer', status: 'ACTIVE' });
  const customer = await Customer.create({ userId: user._id, name: 'Asha', walletBalance: 20000 });
  await Plan.create({ name: 'Flexy Monthly', serviceType: 'Home-to-Office', tier: 'Flexy', durationDays: 30,
    price: 4699, flexyPrices: { trips20: 4699, trips30: 6999 }, isActive: true });
  await Plan.create({ name: 'Shuttle Pass', serviceType: 'Stop-to-Stop', tier: 'Standard', durationDays: 30,
    price: 1499, isActive: true });
  return { user, customer };
}

test('Flexy pass charges once and each scheduled one-way ride uses one trip', async () => {
  const { user, customer } = await seed();
  const result = await subscriptionService.createSubscription({ userId: user._id, subscriptionType: 'FLEXY',
    tripAllowance: 20, paymentMethod: 'wallet' });
  assert.equal(result.subscription.status, 'ACTIVE');
  assert.equal(result.subscription.isPass, true);
  assert.equal(result.subscription.tripsRemaining, 20);
  assert.equal((await Customer.findById(customer._id)).walletBalance, 20000 - 4699);

  const pickupAt = new Date(Date.now() + 3600000);
  const req = { user: { id: user._id }, body: {
    subscriptionId: result.subscription._id,
    pickupLocation: { address: 'Home', coordinates: [77.65, 12.91] },
    dropLocation: { address: 'Office', coordinates: [77.67, 12.95] },
    scheduledPickupAt: pickupAt.toISOString(),
  } };
  const response = { status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
  let error;
  await scheduleRide(req, response, (reason) => { error = reason; });
  assert.equal(error, undefined);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.data.tripsRemaining, 19);
  const ride = await RideRequest.findById(response.body.data.ride._id);
  assert.equal(ride.status, 'SCHEDULED');
  assert.equal(ride.payment.amount, 0);
  assert.equal(String(ride.flexySubscriptionId), String(result.subscription._id));
  assert.equal((await Subscription.findById(result.subscription._id)).tripsRemaining, 19);
});

test('Shuttle pass activates without a fixed pickup slot or daily driver trip', async () => {
  const { user, customer } = await seed();
  const result = await subscriptionService.createSubscription({ userId: user._id, subscriptionType: 'SHUTTLE',
    paymentMethod: 'wallet' });
  assert.equal(result.subscription.status, 'ACTIVE');
  assert.equal(result.subscription.isPass, true);
  assert.deepEqual(result.subscription.scheduleDays, []);
  assert.equal(result.match, null);
  assert.equal((await Customer.findById(customer._id)).walletBalance, 20000 - 1499);
});
