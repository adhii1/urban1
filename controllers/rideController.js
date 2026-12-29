const RideRequest = require('../models/RideRequest');
const Driver = require('../models/Driver');
const formatResponse = require('../utils/responseFormatter');
const asyncWrapper = require('../middleware/asyncWrapper');
const { NotFoundError, ValidationError } = require('../utils/AppError');
const { emitToUser, getIO } = require('../config/socket');
const ridePairing = require('../services/ridePairingService');
const logger = require('../utils/logger');
const Subscription = require('../models/Subscription');
const Customer = require('../models/Customer');
const { randomUUID } = require('crypto');
const { estimateFare } = require('../services/fareService');
const { haversineKm } = require('../utils/geoHelper');

const scheduleRides = asyncWrapper(async (req, res) => {
  const { pickup, drop, stops, slots, preferences, rideClass = 'GO' } = req.body;
  const now = Date.now();
  const latest = now + 90 * 24 * 60 * 60 * 1000;
  const pickups = slots.map((slot) => new Date(slot.pickupAt).getTime());
  if (new Set(pickups).size !== pickups.length || pickups.some((time) => time < now + 15 * 60 * 1000 || time > latest)) {
    throw new ValidationError('Choose unique pickup times between 15 minutes and 90 days from now.');
  }
  if (slots.some((slot) => slot.returnAt && (new Date(slot.returnAt).getTime() <= new Date(slot.pickupAt).getTime() || new Date(slot.returnAt).getTime() > latest))) {
    throw new ValidationError('Return pickup must be after outward pickup and within 90 days.');
  }
  const points = [pickup, ...stops, drop];
  if (points.some((point) => point.coordinates[0] < -180 || point.coordinates[0] > 180 || point.coordinates[1] < -90 || point.coordinates[1] > 90)
    || points.slice(1).some((point, index) => haversineKm(points[index].coordinates, point.coordinates) > 10)
    || haversineKm(pickup.coordinates, drop.coordinates) > 50) {
    throw new ValidationError('Choose locations within the supported service area (10 km per leg, 50 km total).');
  }
  const customer = await Customer.findOne({ userId: req.user.id }).select('name').lean();
  if (!customer) throw new NotFoundError('Customer');
  const scheduleGroupId = randomUUID();
  const makeRide = async (origin, destination, via, at) => {
    const fareEstimate = await estimateFare(origin.coordinates, destination.coordinates, via, at, null, rideClass);
    return {
      scheduleGroupId,
      customerId: req.user.id,
      customerName: customer.name,
      customerPhone: req.user.phone,
      pickupLocation: { ...origin, type: 'Point' },
      dropLocation: { ...destination, type: 'Point' },
      stops: via.map((stop, index) => ({ ...stop, type: 'Point', sequenceOrder: index + 1 })),
      pickupIntent: 'SCHEDULED',
      scheduledPickupAt: at,
      status: 'SCHEDULED',
      preferences,
      rideClass,
      fare: { estimated: fareEstimate.estimated, breakdown: fareEstimate.breakdown, details: fareEstimate.details },
    };
  };
  const rides = [];
  for (const slot of slots) {
    rides.push(await makeRide(pickup, drop, stops, new Date(slot.pickupAt)));
    if (slot.returnAt) rides.push(await makeRide(drop, pickup, [...stops].reverse(), new Date(slot.returnAt)));
  }
  try {
    const created = await RideRequest.insertMany(rides, { ordered: true });
    return res.status(201).json(formatResponse('Scheduled rides booked.', {
      ids: created.map((ride) => ride._id.toString()),
      count: created.length,
    }));
  } catch (error) {
    await RideRequest.deleteMany({ scheduleGroupId, status: 'SCHEDULED' });
    throw error;
  }
});

const getMyRides = asyncWrapper(async (req, res) => {
  const { page = 1, limit = 20, status } = req.query;
  const filter = { customerId: req.user.id, isDeleted: false };
  if (status) filter.status = status;

  const pageNum = Math.max(1, parseInt(page) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [rides, total] = await Promise.all([
    RideRequest.find(filter)
      .populate('acceptedDriverId', 'name vehicleNumber vehicleModel currentLocation upiId')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    RideRequest.countDocuments(filter),
  ]);

  return res.status(200).json(
    formatResponse('Rides fetched.', rides, {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum),
    }),
  );
});

const getRideById = asyncWrapper(async (req, res) => {
  const ride = await RideRequest.findOne({
    _id: req.params.id,
    customerId: req.user.id,
    isDeleted: false,
  })
    .populate('acceptedDriverId', 'name vehicleNumber vehicleModel currentLocation upiId')
    .lean();

  if (!ride) throw new NotFoundError('Ride');

  return res.status(200).json(formatResponse('Ride fetched.', ride));
});

const getActiveRide = asyncWrapper(async (req, res) => {
  const ride = await RideRequest.findOne({
    customerId: req.user.id,
    // Scheduled reservations are listed in My Mobility. Keep this endpoint
    // focused on live rides so a later reservation cannot hide an active cab.
    status: { $in: ['PENDING', 'ACCEPTED', 'DRIVER_ARRIVING', 'IN_PROGRESS'] },
    isDeleted: false,
  })
    .populate('acceptedDriverId', 'name vehicleNumber vehicleModel currentLocation upiId')
    .sort({ createdAt: -1 })
    .lean();

  return res.status(200).json(formatResponse('Active ride.', ride || null));
});

const cancelRide = asyncWrapper(async (req, res) => {
  const { reason } = req.body;

  // Atomic cancel: check ownership + status in one operation.
  const ride = await RideRequest.findOneAndUpdate(
    {
      _id: req.params.id,
      customerId: req.user.id,
      isDeleted: false,
      status: { $in: ['PENDING', 'SCHEDULED', 'ACCEPTED', 'DRIVER_ARRIVING'] },
    },
    {
      $set: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: reason || 'Customer cancelled',
        ttlAt: new Date(),
      },
    },
    { new: true }
  );

  if (!ride) {
    // Check if ride exists at all to give a better error message
    const exists = await RideRequest.findOne({ _id: req.params.id, customerId: req.user.id, isDeleted: false })
      .select('status acceptedDriverId customerId matchedDrivers')
      .lean();
    if (!exists) throw new NotFoundError('Ride');
    throw new ValidationError('Cannot cancel ride in current status.');
  }

  if (ride.flexySubscriptionId && !ride.pickupAt) {
    await Subscription.updateOne({ _id: ride.flexySubscriptionId }, { $inc: { tripsRemaining: 1 } });
  }

  // matchedDrivers are cleared by the pre-save hook on CANCELLED, but since
  // we used findOneAndUpdate the hook doesn't fire. Capture from the update.
  // For notifications we need the pre-cancel state — query it separately.
  const preCancelRide = await RideRequest.findOne({ _id: ride._id })
    .select('acceptedDriverId customerId matchedDrivers')
    .lean();
  const preCancelMatchedDrivers = preCancelRide?.matchedDrivers || [];
  const preCancelAcceptedDriverId = preCancelRide?.acceptedDriverId;

  // Notify all matched drivers
  const driverIds = [];
  if (preCancelMatchedDrivers.length) {
    for (const md of preCancelMatchedDrivers) {
      if (md.driverId) driverIds.push(md.driverId);
    }
  }
  if (preCancelAcceptedDriverId && !driverIds.some((id) => id.toString() === preCancelAcceptedDriverId.toString())) {
    driverIds.push(preCancelAcceptedDriverId);
  }
  if (driverIds.length) {
    const drivers = await Driver.find({ _id: { $in: driverIds } }).select('_id userId').lean();
    for (const driver of drivers) {
      emitToUser('driver', driver.userId.toString(), 'ride:unavailable', {
        rideRequestId: ride._id,
        message: preCancelAcceptedDriverId && driver._id.toString() === preCancelAcceptedDriverId.toString()
          ? 'Customer cancelled the ride'
          : 'The ride you were offered has been cancelled',
      });
    }
  }

  if (preCancelAcceptedDriverId) {
    await Driver.findByIdAndUpdate(preCancelAcceptedDriverId, { isAvailable: true });
    ridePairing.clearPairing(preCancelAcceptedDriverId.toString(), ride.customerId.toString());
  }

  try {
    getIO().of('/sockets/admin').emit('ride:update', { rideRequestId: ride._id, status: 'CANCELLED' });
  } catch { /* socket delivery is best-effort */ }
  const { publishCustomerOperation } = require('../services/customerOperationService');
  await publishCustomerOperation({
    type: 'RIDE_CANCELLED',
    customerId: ride.customerId,
    title: 'Customer cancelled a ride',
    summary: `Ride ${ride._id.toString().slice(-6).toUpperCase()} was cancelled.`,
    metadata: { rideId: ride._id.toString(), hadAssignedDriver: Boolean(preCancelAcceptedDriverId) },
  });

  return res.status(200).json(formatResponse('Ride cancelled.', ride));
});

/**
 * POST /api/v1/rides/:id/sos
 * Safety alert for an active cab. Stores the alert, tells connected admins,
 * and leaves an auditable customer-operation notice.
 */
const triggerRideSos = asyncWrapper(async (req, res) => {
  const SosAlert = require('../models/SosAlert');
  const EmergencyContact = require('../models/EmergencyContact');
  const ride = await RideRequest.findOne({
    _id: req.params.id,
    customerId: req.user.id,
    isDeleted: false,
  }).select('_id customerId pickupLocation acceptedDriverId status').lean();
  if (!ride) throw new NotFoundError('Ride');

  const customer = await Customer.findOne({ userId: req.user.id }).select('_id').lean();
  if (!customer) throw new NotFoundError('Customer');

  const contacts = await EmergencyContact.find({ customerId: customer._id }).select('_id').lean();

  const coords = Array.isArray(req.body?.coordinates) && req.body.coordinates.length === 2
    ? req.body.coordinates
    : ride.pickupLocation?.coordinates || [0, 0];
  const alert = await SosAlert.create({
    customerId: customer._id,
    location: { type: 'Point', coordinates: coords },
    notifiedContacts: contacts.length,
  });

  const { publishCustomerOperation } = require('../services/customerOperationService');
  await publishCustomerOperation({
    type: 'SOS_TRIGGERED',
    customerId: customer._id,
    title: 'SOS alert triggered during a cab ride',
    summary: `Customer triggered emergency SOS on ride ${ride._id.toString().slice(-6).toUpperCase()}.`,
    metadata: { sosAlertId: alert._id.toString(), rideId: ride._id.toString(), notifiedContacts: contacts.length },
  });

  try {
    getIO().of('/sockets/admin').emit('sos:alert', {
      alertId: alert._id,
      rideId: ride._id,
      customerId: customer._id,
      coordinates: coords,
      createdAt: alert.createdAt,
    });
  } catch { /* admin delivery is best-effort */ }

  logger.warn('[SOS] Cab ride emergency alert triggered', { rideId: ride._id.toString(), customerId: customer._id.toString() });

  return res.status(201).json(formatResponse('Emergency alert sent.', {
    alertId: alert._id,
    notifiedContacts: contacts.length,
  }));
});

module.exports = {
  scheduleRides,
  getMyRides,
  getRideById,
  getActiveRide,
  cancelRide,
  triggerRideSos,
};
