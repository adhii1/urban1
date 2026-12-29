const RideRequest = require('../models/RideRequest');
const { ValidationError } = require('../utils/AppError');

const FLEXY_CODES = Object.freeze({
  INVALID_PICKUP_INTENT: 'INVALID_FLEXY_PICKUP_INTENT',
  INVALID_SCHEDULED_PICKUP_AT: 'INVALID_FLEXY_SCHEDULED_PICKUP_AT',
  PAST_SCHEDULED_PICKUP_AT: 'PAST_FLEXY_SCHEDULED_PICKUP_AT',
  IMMEDIATE_SCHEDULED_PICKUP_AT: 'IMMEDIATE_FLEXY_SCHEDULED_PICKUP_AT',
});

const PENDING_RIDE_EXPIRY_MS = 5 * 60 * 1000;
const SCHEDULED_DISPATCH_LEAD_MS = 15 * 60 * 1000;

function flexyValidationError(code, message) {
  return new ValidationError(message, { code });
}

function normalizeScheduledPickupAt(scheduledPickupAt, now) {
  if (scheduledPickupAt instanceof Date) {
    if (Number.isNaN(scheduledPickupAt.getTime())) {
      throw flexyValidationError(FLEXY_CODES.INVALID_SCHEDULED_PICKUP_AT, 'Scheduled pickup time must be a valid date.');
    }
    return scheduledPickupAt;
  }

  const parsed = new Date(scheduledPickupAt);
  if (scheduledPickupAt === undefined || scheduledPickupAt === null || Number.isNaN(parsed.getTime())) {
    throw flexyValidationError(FLEXY_CODES.INVALID_SCHEDULED_PICKUP_AT, 'Scheduled pickup time must be a valid date.');
  }
  return parsed;
}

/**
 * Create an on-demand Flexy RideRequest with an explicit pickup lifecycle.
 * Scheduled pickup times are always validated again on the server because
 * socket/API validation alone cannot protect direct service callers.
 */
async function createFlexyRide({
  customerId,
  pickupLocation,
  dropLocation,
  pickupIntent,
  scheduledPickupAt,
  ...rideDetails
}) {
  const now = new Date();

  if (!['IMMEDIATE', 'SCHEDULED'].includes(pickupIntent)) {
    throw flexyValidationError(FLEXY_CODES.INVALID_PICKUP_INTENT, 'Pickup intent must be IMMEDIATE or SCHEDULED.');
  }

  if (pickupIntent === 'IMMEDIATE' && scheduledPickupAt !== undefined && scheduledPickupAt !== null) {
    throw flexyValidationError(FLEXY_CODES.IMMEDIATE_SCHEDULED_PICKUP_AT, 'Immediate rides cannot include a scheduled pickup time.');
  }

  let normalizedScheduledPickupAt;
  if (pickupIntent === 'SCHEDULED') {
    normalizedScheduledPickupAt = normalizeScheduledPickupAt(scheduledPickupAt, now);
    if (normalizedScheduledPickupAt <= now) {
      throw flexyValidationError(FLEXY_CODES.PAST_SCHEDULED_PICKUP_AT, 'Scheduled pickup time must be in the future.');
    }
  }

  return RideRequest.create({
    customerId,
    pickupLocation,
    dropLocation,
    ...rideDetails,
    pickupIntent,
    scheduledPickupAt: normalizedScheduledPickupAt,
    status: pickupIntent === 'SCHEDULED' ? 'SCHEDULED' : 'PENDING',
  });
}

/** Promote scheduled rides shortly before pickup so a driver can be matched in time. */
async function promoteDueFlexyRides(now = new Date()) {
  const evaluationTime = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(evaluationTime.getTime())) {
    throw flexyValidationError(FLEXY_CODES.INVALID_SCHEDULED_PICKUP_AT, 'Promotion time must be a valid date.');
  }

  const promotedRideIds = [];
  const dispatchCutoff = new Date(evaluationTime.getTime() + SCHEDULED_DISPATCH_LEAD_MS);

  while (true) {
    const dueRide = await RideRequest.findOne({
      status: 'SCHEDULED',
      pickupIntent: 'SCHEDULED',
      scheduledPickupAt: { $lte: dispatchCutoff },
      isDeleted: false,
    }).select('_id scheduledPickupAt').lean();
    if (!dueRide) break;
    // The matching window starts before pickup, but should remain open until
    // shortly after pickup if no driver accepts the first offer.
    const expiresAt = new Date(Math.max(evaluationTime.getTime(), dueRide.scheduledPickupAt.getTime()) + PENDING_RIDE_EXPIRY_MS);
    const promotedRide = await RideRequest.findOneAndUpdate(
      {
        _id: dueRide._id,
        status: 'SCHEDULED',
        pickupIntent: 'SCHEDULED',
        isDeleted: false,
      },
      {
        $set: {
          status: 'PENDING',
          requestedAt: evaluationTime,
          expiresAt,
        },
      },
      {
        new: true,
        projection: { _id: 1 },
      },
    );

    if (promotedRide) promotedRideIds.push(promotedRide._id);
  }

  return { promotedCount: promotedRideIds.length, promotedRideIds };
}

module.exports = {
  FLEXY_CODES,
  PENDING_RIDE_EXPIRY_MS,
  SCHEDULED_DISPATCH_LEAD_MS,
  createFlexyRide,
  promoteDueFlexyRides,
};
