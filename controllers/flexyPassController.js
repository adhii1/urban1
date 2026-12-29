const Customer = require('../models/Customer');
const Subscription = require('../models/Subscription');
const { createFlexyRide } = require('../services/flexyService');
const { ValidationError, NotFoundError } = require('../utils/AppError');
const asyncWrapper = require('../middleware/asyncWrapper');
const formatResponse = require('../utils/responseFormatter');

function validLocation(location) {
  return location && typeof location.address === 'string' && location.address.trim()
    && Array.isArray(location.coordinates) && location.coordinates.length === 2
    && location.coordinates.every(Number.isFinite);
}

// One scheduled one-way request consumes exactly one trip from the pass.
const scheduleRide = asyncWrapper(async (req, res) => {
  const { subscriptionId, pickupLocation, dropLocation, scheduledPickupAt, preferences } = req.body || {};
  if (!validLocation(pickupLocation) || !validLocation(dropLocation)) {
    throw new ValidationError('Choose valid pickup and drop locations.');
  }
  const pickupAt = new Date(scheduledPickupAt);
  if (Number.isNaN(pickupAt.getTime()) || pickupAt.getTime() < Date.now() + 15 * 60 * 1000) {
    throw new ValidationError('Book at least 15 minutes before pickup.');
  }
  const customer = await Customer.findOne({ userId: req.user.id });
  if (!customer) throw new NotFoundError('Customer');
  const subscription = await Subscription.findOneAndUpdate({
    _id: subscriptionId,
    customerId: customer._id,
    subscriptionType: 'FLEXY',
    status: 'ACTIVE',
    isDeleted: false,
    tripsRemaining: { $gte: 1 },
    startDate: { $lte: pickupAt },
    endDate: { $gt: pickupAt },
  }, { $inc: { tripsRemaining: -1 } }, { new: true });
  if (!subscription) {
    throw new ValidationError('Your Flexy pass has no trips left or does not cover this pickup date.');
  }
  try {
    const ride = await createFlexyRide({
      customerId: req.user.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      pickupLocation: { ...pickupLocation, type: 'Point' },
      dropLocation: { ...dropLocation, type: 'Point' },
      pickupIntent: 'SCHEDULED',
      scheduledPickupAt: pickupAt,
      flexySubscriptionId: subscription._id,
      preferences: preferences && typeof preferences === 'object' ? preferences : {},
      payment: { amount: 0, status: 'completed', verifiedAt: new Date() },
    });
    return res.status(201).json(formatResponse('Flexy ride scheduled. One trip was used from your pass.', {
      ride, tripsRemaining: subscription.tripsRemaining,
    }));
  } catch (error) {
    await Subscription.updateOne({ _id: subscription._id }, { $inc: { tripsRemaining: 1 } });
    throw error;
  }
});

module.exports = { scheduleRide };
