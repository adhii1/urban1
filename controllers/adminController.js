const User = require('../models/User');
const Driver = require('../models/Driver');
const Customer = require('../models/Customer');
const Trip = require('../models/Trip');
const Route = require('../models/Route');
const Plan = require('../models/Plan');
const Subscription = require('../models/Subscription');
const PauseRequest = require('../models/PauseRequest');
const Admin = require('../models/Admin');
const Settings = require('../models/Settings');
const OperationalException = require('../models/OperationalException');
const Area = require('../models/Area');
const Zone = require('../models/Zone');
const Corporate = require('../models/Corporate');
const CorporateJoinRequest = require('../models/CorporateJoinRequest');
const {
  applyDriverChange,
  reconcileStopChange,
  resolveManifestConflict,
} = require('../services/routeReconciliationService');
const { hashPassword } = require('../utils/passwordHelper');
const { CURRENT_STATUSES, repointPrimarySubscription } = require('../services/subscriptionService');
const { buildTripManifest } = require('../utils/geoHelper');
const formatResponse = require('../utils/responseFormatter');
const asyncWrapper = require('../middleware/asyncWrapper');
const { toTripView } = require('../utils/tripView');
const { NotFoundError, ValidationError } = require('../utils/AppError');

// Dashboard
const getDashboard = asyncWrapper(async (req, res) => {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);
  const period = ['today', 'week', 'month'].includes(req.query.period) ? req.query.period : 'today';
  const periodStart = new Date(todayStart);
  if (period === 'week') periodStart.setDate(periodStart.getDate() - 6);
  if (period === 'month') periodStart.setDate(periodStart.getDate() - 29);

  const [totalCustomers, totalDrivers, activeTrips, completedTrips, cancelledTrips, activeSubscriptions] = await Promise.all([
    Customer.countDocuments({ isDeleted: false }),
    Driver.countDocuments({ isDeleted: false }),
    Trip.countDocuments({ status: 'IN_PROGRESS', serviceDate: { $gte: periodStart, $lte: todayEnd }, isDeleted: false }),
    Trip.countDocuments({ status: 'COMPLETED', serviceDate: { $gte: periodStart, $lte: todayEnd }, isDeleted: false }),
    Trip.countDocuments({ status: 'CANCELLED', serviceDate: { $gte: periodStart, $lte: todayEnd }, isDeleted: false }),
    Subscription.countDocuments({ status: 'ACTIVE', isDeleted: false }),
  ]);

  return res.status(200).json(formatResponse('Dashboard stats aggregated successfully.', {
    totalCustomers,
    totalDrivers,
    activeTrips,
    completedTrips,
    cancelledTrips,
    activeSubscriptions,
  }));
});

// Drivers CRUD
const getDrivers = asyncWrapper(async (req, res) => {
  const drivers = await Driver.find()
    .populate('userId', 'phone status')
    .populate('routeId', 'name')
    .populate('areaId', 'name')
    .populate('zoneId', 'name code');
  return res.status(200).json(formatResponse('Drivers listed successfully.', drivers));
});

/**
 * GET /api/v1/admin/drivers/export
 * Export driver records as CSV (opens directly in Excel/Sheets).
 * Optional `?fields=driverCode,name,phone,...` picks & orders columns.
 */
const exportDrivers = asyncWrapper(async (req, res) => {
  const drivers = await Driver.find()
    .populate('userId', 'phone status')
    .populate('areaId', 'name')
    .populate('zoneId', 'name code')
    .lean();

  // All available columns → value extractor.
  const COLUMNS = {
    driverCode: (d) => d.driverCode || '',
    name: (d) => d.name || '',
    phone: (d) => d.userId?.phone || '',
    status: (d) => d.status || '',
    zone: (d) => (d.zoneId ? `${d.zoneId.code ? d.zoneId.code + ' ' : ''}${d.zoneId.name || ''}`.trim() : ''),
    area: (d) => d.areaId?.name || '',
    vehicleNumber: (d) => d.vehicleNumber || '',
    vehicleModel: (d) => d.vehicleModel || '',
    vehicleCapacity: (d) => (d.vehicleCapacity != null ? d.vehicleCapacity : ''),
    licenseNumber: (d) => d.licenseNumber || '',
    upiId: (d) => d.upiId || '',
    ownerName: (d) => d.owner?.name || '',
    ownerPhone: (d) => d.owner?.phone || '',
    accountHolderName: (d) => d.bankDetails?.accountHolderName || '',
    accountNumber: (d) => d.bankDetails?.accountNumber || '',
    ifsc: (d) => d.bankDetails?.ifsc || '',
    bankName: (d) => d.bankDetails?.bankName || '',
    averageRating: (d) => (d.averageRating != null ? d.averageRating : ''),
    activeSubscriptions: (d) => (d.activeSubscriptionCount != null ? d.activeSubscriptionCount : 0),
    createdAt: (d) => (d.createdAt ? new Date(d.createdAt).toISOString() : ''),
  };

  const requested = (req.query.fields || '').split(',').map((f) => f.trim()).filter(Boolean);
  const fields = requested.length ? requested.filter((f) => COLUMNS[f]) : Object.keys(COLUMNS);

  // Escape a value for CSV. Two layers:
  //  1. Formula-injection guard: a cell that begins with = + - @ (or tab/CR)
  //     is executed as a formula by Excel/Sheets. Prefix such values with a
  //     single quote so they render as literal text. Driver/owner/bank names
  //     are free text, so this is required, not optional.
  //  2. RFC-4180 quoting: wrap in quotes and double internal quotes when the
  //     value contains a quote, comma, or newline.
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const header = fields.join(',');
  const rows = drivers.map((d) => fields.map((f) => esc(COLUMNS[f](d))).join(','));
  // BOM so Excel opens UTF-8 correctly.
  const csv = '\uFEFF' + [header, ...rows].join('\r\n');

  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="drivers-${stamp}.csv"`);
  return res.status(200).send(csv);
});

const getDriverById = asyncWrapper(async (req, res) => {
  const driver = await Driver.findById(req.params.id)
    .populate('routeId')
    .populate('areaId', 'name')
    .populate('zoneId', 'name code');
  if (!driver) throw new NotFoundError('Driver');
  return res.status(200).json(formatResponse('Driver profile retrieved.', driver));
});

/**
 * Generate the next sequential driver code, e.g. DRV-0001, DRV-0002.
 * Scans the highest existing numeric suffix so codes stay stable and unique.
 */
async function nextDriverCode() {
  const last = await Driver.findOne({ driverCode: /^DRV-\d+$/ })
    .sort({ driverCode: -1 })
    .select('driverCode')
    .lean();
  let n = 1;
  if (last?.driverCode) {
    const parsed = parseInt(last.driverCode.replace('DRV-', ''), 10);
    if (!Number.isNaN(parsed)) n = parsed + 1;
  }
  return `DRV-${String(n).padStart(4, '0')}`;
}

const createDriver = asyncWrapper(async (req, res) => {
  const { phone, password, name, vehicleNumber, vehicleModel, vehicleCapacity, licenseNumber, routeId, areaId, zoneId, upiId, owner, bankDetails } = req.body;

  if (!password) throw new ValidationError('Password is required');

  const existingUser = await User.findOne({ phone });
  if (existingUser) throw new ValidationError('Phone number already registered');

  const hashedPassword = await hashPassword(password);
  const user = await User.create({ phone, password: hashedPassword, role: 'Driver', status: 'ACTIVE' });

  const driver = await Driver.create({
    userId: user._id,
    driverCode: await nextDriverCode(),
    name,
    vehicleNumber,
    vehicleModel,
    vehicleCapacity: vehicleCapacity || 6,
    licenseNumber,
    // Same rationale as admin-created Corporate accounts: an admin creating
    // the driver directly is itself the approval, unlike driver
    // self-registration which starts PENDING_APPROVAL (the schema default)
    // until admin review. Without this, admin-created drivers were silently
    // stuck PENDING_APPROVAL and blocked from accepting rides.
    status: 'ACTIVE',
    routeId,
    areaId: areaId || undefined,
    zoneId: zoneId || undefined,
    upiId: upiId || undefined,
    owner: owner ? {
      name: owner.name || undefined,
      phone: owner.phone || undefined,
    } : undefined,
    bankDetails: bankDetails ? {
      accountHolderName: bankDetails.accountHolderName || undefined,
      accountNumber: bankDetails.accountNumber || undefined,
      ifsc: bankDetails.ifsc || undefined,
      bankName: bankDetails.bankName || undefined,
      proofUrl: bankDetails.proofUrl || undefined,
    } : undefined,
  });

  return res.status(201).json(formatResponse('Driver created successfully.', driver));
});

const updateDriver = asyncWrapper(async (req, res) => {
  const { name, vehicleNumber, vehicleModel, vehicleCapacity, licenseNumber, routeId, areaId, zoneId, upiId, owner, bankDetails, status, password } = req.body;
  const driver = await Driver.findById(req.params.id);
  if (!driver) throw new NotFoundError('Driver');

  if (name !== undefined) driver.name = name;
  if (vehicleNumber !== undefined) driver.vehicleNumber = vehicleNumber;
  if (vehicleModel !== undefined) driver.vehicleModel = vehicleModel;
  if (vehicleCapacity !== undefined) driver.vehicleCapacity = vehicleCapacity;
  if (licenseNumber !== undefined) driver.licenseNumber = licenseNumber;
  if (routeId !== undefined) driver.routeId = routeId || null;
  if (areaId !== undefined) driver.areaId = areaId || null;
  if (zoneId !== undefined) driver.zoneId = zoneId || null;
  if (upiId !== undefined) driver.upiId = upiId;
  if (owner !== undefined) {
    driver.owner = {
      name: owner?.name || undefined,
      phone: owner?.phone || undefined,
    };
  }
  if (bankDetails !== undefined) {
    driver.bankDetails = {
      accountHolderName: bankDetails?.accountHolderName || undefined,
      accountNumber: bankDetails?.accountNumber || undefined,
      ifsc: bankDetails?.ifsc || undefined,
      bankName: bankDetails?.bankName || undefined,
      proofUrl: bankDetails?.proofUrl || undefined,
    };
  }
  if (status !== undefined) driver.status = status;

  // Backfill a driver code for legacy drivers that predate this field.
  if (!driver.driverCode) driver.driverCode = await nextDriverCode();

  await driver.save();

  if (password) {
    const user = await User.findById(driver.userId);
    if (user) {
      user.password = await hashPassword(password);
      await user.save();
    }
  }

  return res.status(200).json(formatResponse('Driver updated successfully.', driver));
});

const deleteDriver = asyncWrapper(async (req, res) => {
  const driver = await Driver.findById(req.params.id);
  if (!driver) throw new NotFoundError('Driver');

  driver.isDeleted = true;
  driver.deletedAt = new Date();
  driver.deletedBy = req.user.id;
  await driver.save();

  const user = await User.findById(driver.userId);
  if (user) {
    user.isDeleted = true;
    await user.save();
  }

  return res.status(200).json(formatResponse('Driver deleted successfully.'));
});

// Customers CRUD
const getCustomers = asyncWrapper(async (req, res) => {
  const customers = await Customer.find().populate('userId', 'phone status').populate('subscriptionId');
  return res.status(200).json(formatResponse('Customers listed successfully.', customers));
});

const getCustomerById = asyncWrapper(async (req, res) => {
  const customer = await Customer.findById(req.params.id).populate('subscriptionId');
  if (!customer) throw new NotFoundError('Customer');
  return res.status(200).json(formatResponse('Customer profile retrieved.', customer));
});

const createCustomer = asyncWrapper(async (req, res) => {
  const { phone, password, name, homeLocation, pickupLocation, dropLocation } = req.body;

  if (!password) throw new ValidationError('Password is required');

  const existingUser = await User.findOne({ phone });
  if (existingUser) throw new ValidationError('Phone number already registered');

  const hashedPassword = await hashPassword(password);
  const user = await User.create({ phone, password: hashedPassword, role: 'Customer', status: 'ACTIVE' });

  const customer = await Customer.create({
    userId: user._id,
    name,
    homeLocation,
    pickupLocation,
    dropLocation,
  });

  return res.status(201).json(formatResponse('Customer created successfully.', customer));
});

const updateCustomer = asyncWrapper(async (req, res) => {
  const { name, homeLocation, pickupLocation, dropLocation, status } = req.body;
  const customer = await Customer.findById(req.params.id);
  if (!customer) throw new NotFoundError('Customer');

  if (name !== undefined) customer.name = name;
  if (homeLocation !== undefined) customer.homeLocation = homeLocation;
  if (pickupLocation !== undefined) customer.pickupLocation = pickupLocation;
  if (dropLocation !== undefined) customer.dropLocation = dropLocation;
  if (status !== undefined) customer.status = status;

  await customer.save();
  return res.status(200).json(formatResponse('Customer updated successfully.', customer));
});

const deleteCustomer = asyncWrapper(async (req, res) => {
  const customer = await Customer.findById(req.params.id);
  if (!customer) throw new NotFoundError('Customer');

  customer.isDeleted = true;
  customer.deletedAt = new Date();
  customer.deletedBy = req.user.id;
  await customer.save();

  const user = await User.findById(customer.userId);
  if (user) {
    user.isDeleted = true;
    await user.save();
  }

  return res.status(200).json(formatResponse('Customer deleted successfully.'));
});

const banCustomer = asyncWrapper(async (req, res) => {
  const customer = await Customer.findById(req.params.id);
  if (!customer) throw new NotFoundError('Customer');

  customer.status = 'BANNED';
  await customer.save();

  const user = await User.findById(customer.userId);
  if (user) {
    user.status = 'SUSPENDED';
    await user.save();
  }

  return res.status(200).json(formatResponse('Customer banned successfully.', customer));
});

// Trips CRUD
const getTrips = asyncWrapper(async (req, res) => {
  const filter = {};
  if (req.query.future === 'true') {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // Legacy trips do not have serviceDate; retain their planned-date view.
    filter.$or = [
      { serviceDate: { $gte: today } },
      { serviceDate: { $exists: false }, tripDate: { $gte: today } },
    ];
  }
  if (req.query.status) filter.status = req.query.status;

  const trips = await Trip.find(filter)
    .populate('driverId', 'name')
    .populate('passengers.customerId', 'name')
    // Route-based trips keep their riders in `manifest`; without this the admin
    // console listed them as unidentified entries.
    .populate('manifest.customer', 'name')
    .sort({ serviceDate: 1 })
    .lean();
  return res.status(200).json(formatResponse('Trips listed successfully.', trips.map((t) => toTripView(t))));
});

const getTripById = asyncWrapper(async (req, res) => {
  const trip = await Trip.findById(req.params.id)
    .populate('driverId', 'name vehicleNumber')
    .populate('passengers.customerId', 'name pickupLocation dropLocation')
    .populate('manifest.customer', 'name pickupLocation dropLocation')
    .lean();
  if (!trip) throw new NotFoundError('Trip');
  return res.status(200).json(formatResponse('Trip details retrieved.', toTripView(trip)));
});

const createTrip = asyncWrapper(async (req, res) => {
  const { routeId, driverId, tripDate, customerIds } = req.body;

  const driver = await Driver.findById(driverId);
  if (!driver) throw new NotFoundError('Driver');

  if (customerIds && customerIds.length > driver.vehicleCapacity) {
    throw new ValidationError('Customer count exceeds vehicle capacity');
  }

  const manifest = await buildTripManifest(customerIds || [], routeId);

  const trip = await Trip.create({
    routeId,
    driverId,
    tripDate,
    manifest,
  });

  return res.status(201).json(formatResponse('Trip created successfully.', trip));
});

const updateTrip = asyncWrapper(async (req, res) => {
  const { routeId, driverId, tripDate, status, customers } = req.body;
  const trip = await Trip.findById(req.params.id);
  if (!trip) throw new NotFoundError('Trip');

  // Validate status transitions
  const validTransitions = {
    SCHEDULED: ['IN_PROGRESS', 'CANCELLED'],
    IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
    COMPLETED: [],
    CANCELLED: [],
  };

  if (status !== undefined) {
    if (!validTransitions[trip.status] || !validTransitions[trip.status].includes(status)) {
      throw new ValidationError(`Cannot transition trip from "${trip.status}" to "${status}".`);
    }
    trip.status = status;
    if (status === 'COMPLETED') {
      trip.completedAt = new Date();
    }
  }

  if (routeId !== undefined) trip.routeId = routeId;
  if (driverId !== undefined) trip.driverId = driverId;
  if (tripDate !== undefined) trip.tripDate = tripDate;
  if (customers !== undefined) {
    trip.manifest = await buildTripManifest(customers, routeId || trip.routeId);
  }

  await trip.save();
  return res.status(200).json(formatResponse('Trip updated successfully.', trip));
});

const deleteTrip = asyncWrapper(async (req, res) => {
  const trip = await Trip.findById(req.params.id);
  if (!trip) throw new NotFoundError('Trip');

  trip.isDeleted = true;
  trip.deletedAt = new Date();
  trip.deletedBy = req.user.id;
  await trip.save();

  return res.status(200).json(formatResponse('Trip deleted successfully.'));
});

const reassignTrip = asyncWrapper(async (req, res) => {
  const { driverId, customers } = req.body;
  const trip = await Trip.findById(req.params.id);
  if (!trip) throw new NotFoundError('Trip');

  // Only SCHEDULED trips can be reassigned
  if (trip.status !== 'SCHEDULED') {
    throw new ValidationError(`Cannot reassign trip with status "${trip.status}". Only SCHEDULED trips can be reassigned.`);
  }

  if (driverId !== undefined) {
    const driver = await Driver.findById(driverId);
    if (!driver) throw new NotFoundError('Driver');
    if (driver.status !== 'ACTIVE') throw new ValidationError('Driver is not active');
    trip.driverId = driverId;
  }
  if (customers !== undefined) {
    trip.manifest = await buildTripManifest(customers, trip.routeId);
  }

  await trip.save();
  return res.status(200).json(formatResponse('Trip reassigned successfully.', trip));
});

// Routes CRUD
const getRoutes = asyncWrapper(async (req, res) => {
  const routes = await Route.find().populate('assignedDriver', 'name');
  return res.status(200).json(formatResponse('Routes listed successfully.', routes));
});

const createRoute = asyncWrapper(async (req, res) => {
  const { name, startLocation, endLocation, stops, assignedDriver } = req.body;
  const route = await Route.create({ name, startLocation, endLocation, stops, assignedDriver });
  // Link driver to this route
  if (assignedDriver) {
    await Driver.findByIdAndUpdate(assignedDriver, { routeId: route._id });
  }
  return res.status(201).json(formatResponse('Route created successfully.', route));
});

const updateRoute = asyncWrapper(async (req, res) => {
  const { name, startLocation, endLocation, stops, assignedDriver, status } = req.body;
  const route = await Route.findById(req.params.id);
  if (!route) throw new NotFoundError('Route');

  const previousRoute = route.toObject();
  const driverChanged = assignedDriver !== undefined
    && String(route.assignedDriver || '') !== String(assignedDriver || '');

  // A configured route driver must be active before the route or any future
  // trip is updated. Clearing the assignment remains supported.
  if (driverChanged && assignedDriver) {
    const nextDriver = await Driver.findOne({ _id: assignedDriver, status: 'ACTIVE' });
    if (!nextDriver) throw new ValidationError('The assigned route driver must be active.');
  }

  if (name !== undefined) route.name = name;
  if (startLocation !== undefined) route.startLocation = startLocation;
  if (endLocation !== undefined) route.endLocation = endLocation;
  if (stops !== undefined) route.stops = stops;
  if (driverChanged) {
    if (route.assignedDriver) {
      await Driver.findByIdAndUpdate(route.assignedDriver, { $unset: { routeId: 1 } });
    }
    route.assignedDriver = assignedDriver || null;
    if (assignedDriver) {
      await Driver.findByIdAndUpdate(assignedDriver, { routeId: route._id });
    }
  }
  if (status !== undefined) route.status = status;

  await route.save();

  if (driverChanged) {
    await applyDriverChange(route._id, route.assignedDriver);
  }
  if (stops !== undefined || status !== undefined) {
    await reconcileStopChange(route._id, { route: route.toObject(), previousRoute });
  }

  return res.status(200).json(formatResponse('Route updated successfully.', route));
});

const deleteRoute = asyncWrapper(async (req, res) => {
  const route = await Route.findById(req.params.id);
  if (!route) throw new NotFoundError('Route');

  route.isDeleted = true;
  await route.save();
  await reconcileStopChange(route._id, { route: route.toObject() });

  return res.status(200).json(formatResponse('Route deleted successfully.'));
});

function buildReplacementStopOptions(route) {
  if (!route || route.status !== 'ACTIVE' || route.isDeleted) return null;

  const stops = [...(route.stops || [])]
    .filter((stop) => stop.stopId)
    .sort((left, right) => left.sequenceOrder - right.sequenceOrder)
    .map((stop) => ({
      stopId: stop.stopId,
      stopName: stop.stopName,
      sequenceOrder: stop.sequenceOrder,
    }));

  return {
    pickupStops: stops.filter((pickupStop) => stops.some(
      (dropStop) => pickupStop.sequenceOrder < dropStop.sequenceOrder
    )),
    dropStopsByPickupStopId: Object.fromEntries(stops.map((pickupStop) => [
      pickupStop.stopId,
      stops.filter((dropStop) => pickupStop.sequenceOrder < dropStop.sequenceOrder),
    ])),
  };
}

const getOperationalExceptions = asyncWrapper(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  else filter.status = 'OPEN';
  if (req.query.type) filter.type = req.query.type;
  if (req.query.routeId) filter.routeId = req.query.routeId;

  const exceptions = await OperationalException.find(filter)
    .populate('routeId', 'name status isDeleted stops')
    .populate('tripId', 'serviceDate tripDate status')
    .populate('subscriptionId', 'pickupStopId dropStopId status')
    .sort({ serviceDate: 1, createdAt: -1 })
    .lean();

  const observableExceptions = exceptions.map((exception) => ({
    ...exception,
    // The console receives only choices that are currently active, distinct,
    // and in forward route order. Resolution remains validated server-side.
    replacementStopOptions: exception.type === 'ROUTE_CHANGE_CONFLICT'
      ? buildReplacementStopOptions(exception.routeId)
      : null,
  }));
  return res.status(200).json(formatResponse('Operational exceptions listed successfully.', observableExceptions));
});

const resolveOperationalException = asyncWrapper(async (req, res) => {
  const result = await resolveManifestConflict({
    exceptionId: req.params.id,
    pickupStopId: req.body.pickupStopId,
    dropStopId: req.body.dropStopId,
    effectiveDate: req.body.effectiveDate,
    notes: req.body.notes,
    resolvedBy: req.user.id,
  });
  return res.status(200).json(formatResponse('Route-change conflict resolved successfully.', result));
});

// Subscriptions
const getSubscriptions = asyncWrapper(async (req, res) => {
  const subscriptions = await Subscription.find()
    .populate('customerId', 'name')
    .populate('planId', 'name serviceType tier price')
    .populate('routeId', 'name startLocation endLocation')
    .populate('assignedDriverId', 'name vehicleNumber vehicleCapacity')
    .populate('assignedAreaId', 'name')
    .sort({ createdAt: -1 });
  return res.status(200).json(formatResponse('Subscriptions listed successfully.', subscriptions));
});

const createSubscription = asyncWrapper(async (req, res) => {
  const { customerId, planId, routeId, startDate } = req.body;

  const plan = await Plan.findById(planId);
  if (!plan) throw new NotFoundError('Plan');

  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + plan.durationDays);

  const subscription = await Subscription.create({
    customerId,
    planId,
    routeId,
    startDate,
    endDate,
    remainingPauseDays: plan.pauseDaysAllowed,
    status: 'ACTIVE',
    // `isCurrent` is the predicate for customer_schedule_slot_unique. Without
    // it, an admin-created subscription is invisible to the customer-side
    // conflict check and could be double-booked against.
    isCurrent: true,
  });

  await Customer.findByIdAndUpdate(customerId, { subscriptionId: subscription._id });

  return res.status(201).json(formatResponse('Subscription created successfully.', subscription));
});

const updateSubscription = asyncWrapper(async (req, res) => {
  const { planId, routeId, startDate, endDate, status } = req.body;
  const update = {};
  if (planId) update.planId = planId;
  if (routeId) update.routeId = routeId;
  if (startDate) update.startDate = startDate;
  if (endDate) update.endDate = endDate;
  if (status) {
    update.status = status;
    // Keep isCurrent in step with status, or a terminal subscription would hold
    // its pickup slot forever and block the customer from re-booking that time.
    update.isCurrent = CURRENT_STATUSES.includes(status);
  }

  const subscription = await Subscription.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
  if (!subscription) throw new NotFoundError('Subscription');

  if (status && !CURRENT_STATUSES.includes(status) && subscription.customerId) {
    await repointPrimarySubscription(subscription.customerId, subscription._id);
  }

  return res.status(200).json(formatResponse('Subscription updated successfully.', subscription));
});

const pauseSubscription = asyncWrapper(async (req, res) => {
  const subscription = await Subscription.findById(req.params.id);
  if (!subscription) throw new NotFoundError('Subscription');
  if (subscription.status !== 'ACTIVE') throw new ValidationError('Only active subscriptions can be paused');

  subscription.status = 'PAUSED';
  if (subscription.remainingPauseDays > 0) {
    subscription.remainingPauseDays -= 1;
  }
  await subscription.save();

  return res.status(200).json(formatResponse('Subscription paused successfully.', subscription));
});

const resumeSubscription = asyncWrapper(async (req, res) => {
  const subscription = await Subscription.findById(req.params.id);
  if (!subscription) throw new NotFoundError('Subscription');
  if (subscription.status !== 'PAUSED') throw new ValidationError('Only paused subscriptions can be resumed');

  subscription.status = 'ACTIVE';
  await subscription.save();

  return res.status(200).json(formatResponse('Subscription resumed successfully.', subscription));
});

const cancelSubscription = asyncWrapper(async (req, res) => {
  const subscription = await Subscription.findById(req.params.id);
  if (!subscription) throw new NotFoundError('Subscription');
  if (subscription.status === 'CANCELLED') throw new ValidationError('Subscription is already cancelled');

  subscription.status = 'CANCELLED';
  subscription.isCurrent = false; // frees the pickup slot
  await subscription.save();

  // Move the customer's primary pointer to a surviving subscription rather than
  // clearing it — customers can hold several, and blanking the pointer would
  // make one whose other subscriptions are still running look unsubscribed.
  if (subscription.customerId) {
    await repointPrimarySubscription(subscription.customerId, subscription._id);
  }

  return res.status(200).json(formatResponse('Subscription cancelled successfully.', subscription));
});

// Plan Management
const getPlans = asyncWrapper(async (req, res) => {
  const plans = await Plan.find().sort({ serviceType: 1, tier: 1 });
  return res.status(200).json(formatResponse('Plans listed successfully.', plans));
});

const createPlan = asyncWrapper(async (req, res) => {
  const { name, serviceType, tier, description, durationDays, price, flexyPrices, pauseDaysAllowed, features, bookingRules } = req.body;

  // Auto-populate booking rules based on tier if not explicitly provided
  let rules = bookingRules || {};
  if (!bookingRules || Object.keys(bookingRules).length === 0) {
    switch (tier) {
      case 'Flexy':
        rules = {
          maxPassengersPerBooking: 1,
          minAdvanceBookingMinutes: 120, // 2 hours
          allowedDaysPerWeek: 7,
          allowedWeekdays: [0, 1, 2, 3, 4, 5, 6],
          isAlternateDay: false,
          isSharedRide: false,
          useManagedStops: false,
        };
        break;
      case 'Hybrid':
        rules = {
          maxPassengersPerBooking: 6,
          minAdvanceBookingMinutes: 0,
          allowedDaysPerWeek: 3,
          allowedWeekdays: [], // Customer picks at subscription time
          isAlternateDay: false,
          isSharedRide: true,
          useManagedStops: true,
        };
        break;
      case 'Weekday':
        rules = {
          maxPassengersPerBooking: 6,
          minAdvanceBookingMinutes: 0,
          allowedDaysPerWeek: 5,
          allowedWeekdays: [1, 2, 3, 4, 5], // Mon-Fri
          isAlternateDay: false,
          isSharedRide: true,
          useManagedStops: true,
        };
        break;
      case 'Standard':
      default:
        rules = {
          maxPassengersPerBooking: 6,
          minAdvanceBookingMinutes: 0,
          allowedDaysPerWeek: 7,
          allowedWeekdays: [0, 1, 2, 3, 4, 5, 6],
          isAlternateDay: false,
          isSharedRide: true,
          useManagedStops: true,
        };
        break;
    }
  }

  const plan = await Plan.create({
    name, serviceType, tier, description, durationDays, price, flexyPrices, pauseDaysAllowed, features,
    bookingRules: rules,
  });
  return res.status(201).json(formatResponse('Plan created successfully.', plan));
});

const updatePlan = asyncWrapper(async (req, res) => {
  const plan = await Plan.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!plan) throw new NotFoundError('Plan');
  return res.status(200).json(formatResponse('Plan updated successfully.', plan));
});

const deletePlan = asyncWrapper(async (req, res) => {
  const plan = await Plan.findByIdAndUpdate(req.params.id, { isDeleted: true }, { new: true });
  if (!plan) throw new NotFoundError('Plan');
  return res.status(200).json(formatResponse('Plan deleted successfully.'));
});

const getAnalytics = asyncWrapper(async (req, res) => {
  const { range = '7d' } = req.query;

  const now = new Date();
  let startDate;
  let daysInRange;

  if (range === '7d') {
    startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    daysInRange = 7;
  } else if (range === '30d') {
    startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    daysInRange = 30;
  } else {
    startDate = new Date(now.getFullYear(), 0, 1);
    daysInRange = Math.ceil((now - startDate) / (24 * 60 * 60 * 1000));
  }

  // Summary metrics
  const [totalTrips, driverCounts, activePasses, revenueAgg, commuteAgg] = await Promise.all([
    Trip.countDocuments({ status: 'COMPLETED', tripDate: { $gte: startDate }, isDeleted: false }),
    Driver.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: null, total: { $sum: 1 }, active: { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } } } }
    ]),
    Subscription.countDocuments({ status: 'ACTIVE', isDeleted: false }),
    Subscription.aggregate([
      { $match: { status: 'ACTIVE', isDeleted: false } },
      { $lookup: { from: 'plans', localField: 'planId', foreignField: '_id', as: 'plan' } },
      { $unwind: { path: '$plan', preserveNullAndEmptyArrays: true } },
      { $group: { _id: null, total: { $sum: { $ifNull: ['$plan.price', 0] } } } }
    ]),
    Trip.aggregate([
      { $match: { status: 'COMPLETED', startedAt: { $ne: null }, completedAt: { $ne: null }, isDeleted: false } },
      { $project: { durationMs: { $subtract: ['$completedAt', '$startedAt'] } } },
      { $group: { _id: null, avgMs: { $avg: '$durationMs' } } }
    ])
  ]);

  const driverData = driverCounts[0] || { total: 0, active: 0 };
  const totalRevenue = revenueAgg[0]?.total || 0;
  const avgCommuteMs = commuteAgg[0]?.avgMs || 0;
  const avgCommuteMinutes = avgCommuteMs > 0 ? Math.round((avgCommuteMs / 60000) * 10) / 10 : null;
  const driverActivePercent = driverData.total > 0 ? Math.round((driverData.active / driverData.total) * 1000) / 10 : 0;

  // Trip trend by date bucket
  let tripTrend;
  if (range === '7d') {
    tripTrend = await Trip.aggregate([
      { $match: { status: 'COMPLETED', serviceDate: { $gte: startDate }, isDeleted: false } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$serviceDate' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    tripTrend = tripTrend.map(t => ({ label: dayNames[new Date(t._id).getDay()], value: t.count }));
  } else if (range === '30d') {
    tripTrend = await Trip.aggregate([
      { $match: { status: 'COMPLETED', serviceDate: { $gte: startDate }, isDeleted: false } },
      { $group: { _id: { $week: '$serviceDate' }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]);
    tripTrend = tripTrend.map((t, i) => ({ label: `W${i + 1}`, value: t.count }));
  } else {
    tripTrend = await Trip.aggregate([
      { $match: { status: 'COMPLETED', serviceDate: { $gte: startDate }, isDeleted: false } },
      { $group: { _id: { $month: '$serviceDate' }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]);
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    tripTrend = tripTrend.map(t => ({ label: monthNames[t._id - 1], value: t.count }));
  }

  // Revenue trend
  let revenueTrend;
  if (range === '7d') {
    revenueTrend = await Subscription.aggregate([
      { $match: { createdAt: { $gte: startDate }, isDeleted: false } },
      { $lookup: { from: 'plans', localField: 'planId', foreignField: '_id', as: 'plan' } },
      { $unwind: { path: '$plan', preserveNullAndEmptyArrays: true } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, total: { $sum: { $ifNull: ['$plan.price', 0] } } } },
      { $sort: { _id: 1 } }
    ]);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    revenueTrend = revenueTrend.map(t => ({ label: dayNames[new Date(t._id).getDay()], value: t.total }));
  } else if (range === '30d') {
    revenueTrend = await Subscription.aggregate([
      { $match: { createdAt: { $gte: startDate }, isDeleted: false } },
      { $lookup: { from: 'plans', localField: 'planId', foreignField: '_id', as: 'plan' } },
      { $unwind: { path: '$plan', preserveNullAndEmptyArrays: true } },
      { $group: { _id: { $week: '$createdAt' }, total: { $sum: { $ifNull: ['$plan.price', 0] } } } },
      { $sort: { _id: 1 } }
    ]);
    revenueTrend = revenueTrend.map((t, i) => ({ label: `W${i + 1}`, value: t.total }));
  } else {
    revenueTrend = await Subscription.aggregate([
      { $match: { createdAt: { $gte: startDate }, isDeleted: false } },
      { $lookup: { from: 'plans', localField: 'planId', foreignField: '_id', as: 'plan' } },
      { $unwind: { path: '$plan', preserveNullAndEmptyArrays: true } },
      { $group: { _id: { $month: '$createdAt' }, total: { $sum: { $ifNull: ['$plan.price', 0] } } } },
      { $sort: { _id: 1 } }
    ]);
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    revenueTrend = revenueTrend.map(t => ({ label: monthNames[t._id - 1], value: t.total }));
  }

  // Route performance
  const routePerformance = await Trip.aggregate([
    { $match: { serviceDate: { $gte: startDate }, isDeleted: false } },
    { $lookup: { from: 'routes', localField: 'routeId', foreignField: '_id', as: 'route' } },
    { $unwind: { path: '$route', preserveNullAndEmptyArrays: true } },
    { $lookup: { from: 'drivers', localField: 'driverId', foreignField: '_id', as: 'driver' } },
    { $unwind: { path: '$driver', preserveNullAndEmptyArrays: true } },
    { $group: {
      _id: '$routeId',
      routeName: { $first: '$route.name' },
      startLocation: { $first: '$route.startLocation' },
      endLocation: { $first: '$route.endLocation' },
      totalTrips: { $sum: 1 },
      completedTrips: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
      totalManifestSize: { $sum: { $size: { $ifNull: ['$passengers', []] } } },
      avgCapacity: { $avg: { $ifNull: ['$driver.vehicleCapacity', 6] } }
    }},
    { $project: {
      routeName: { $concat: [
        { $ifNull: ['$routeName', 'Unknown'] },
        ' (',
        { $ifNull: ['$startLocation', '?'] },
        ' - ',
        { $ifNull: ['$endLocation', '?'] },
        ')'
      ]},
      dailyTrips: { $round: [{ $divide: ['$totalTrips', daysInRange] }, 0] },
      avgOccupancy: { $round: [{ $multiply: [{ $divide: ['$totalManifestSize', { $multiply: [{ $max: ['$totalTrips', 1] }, { $max: ['$avgCapacity', 1] }] }] }, 100] }, 1] },
      onTimeRate: { $round: [{ $multiply: [{ $divide: ['$completedTrips', { $max: ['$totalTrips', 1] }] }, 100] }, 1] },
      revenue: { $multiply: ['$completedTrips', 500] }
    }},
    { $sort: { dailyTrips: -1 } }
  ]);

  return res.status(200).json(formatResponse('Analytics data retrieved.', {
    summary: {
      totalTrips,
      totalRevenue,
      avgCommuteMinutes,
      driverActivePercent,
      activeDrivers: driverData.active,
      totalDrivers: driverData.total,
      activePasses,
    },
    tripTrend,
    revenueTrend,
    routePerformance,
  }));
});

// --- Settings ---
const getSettings = asyncWrapper(async (req, res) => {
  const settings = await Settings.getSettings();
  return res.status(200).json(formatResponse('Settings retrieved.', settings));
});

const updateSettings = asyncWrapper(async (req, res) => {
  const allowedFields = [
    'platformName', 'maxSeatsPerCab', 'autoMatchRadius',
    'sosAutoDispatch', 'maintenanceMode', 'otpExpiryMinutes',
    'commissionRate', 'minFare',
  ];

  const updates = {};
  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }

  const settings = await Settings.findOneAndUpdate(
    { key: 'platform_settings' },
    { $set: updates },
    { new: true, upsert: true, runValidators: true }
  );

  return res.status(200).json(formatResponse('Settings updated.', settings));
});

// --- Admin Profile ---
const getProfile = asyncWrapper(async (req, res) => {
  const admin = await Admin.findOne({ userId: req.user.id });
  if (!admin) throw new NotFoundError('Admin profile');

  const user = await User.findById(req.user.id).select('phone email');

  return res.status(200).json(formatResponse('Profile retrieved.', {
    name: admin.name,
    phone: user?.phone || '',
    email: user?.email || '',
    role: admin.role,
    permissions: admin.permissions,
  }));
});

const updateProfile = asyncWrapper(async (req, res) => {
  const admin = await Admin.findOne({ userId: req.user.id });
  if (!admin) throw new NotFoundError('Admin profile');

  const { name, email } = req.body;

  if (name !== undefined) admin.name = name;
  await admin.save();

  // Update email on User model if provided
  if (email !== undefined) {
    await User.findByIdAndUpdate(req.user.id, { email });
  }

  return res.status(200).json(formatResponse('Profile updated.', {
    name: admin.name,
    email: email || '',
    role: admin.role,
  }));
});

// --- Pause Request Approvals ---
const getPauseRequests = asyncWrapper(async (req, res) => {
  const { status } = req.query;
  const filter = { isDeleted: false };
  if (status) filter.status = status;

  const requests = await PauseRequest.find(filter)
    .populate('customerId', 'name')
    .populate('subscriptionId', 'planId routeId startDate endDate status')
    .sort({ createdAt: -1 });

  return res.status(200).json(formatResponse('Pause requests listed.', requests));
});

const approvePauseRequest = asyncWrapper(async (req, res) => {
  const pauseRequest = await PauseRequest.findById(req.params.id);
  if (!pauseRequest) throw new NotFoundError('Pause request');
  if (pauseRequest.status !== 'PENDING') throw new ValidationError('Only pending requests can be approved.');

  pauseRequest.status = 'APPROVED';
  pauseRequest.approvedBy = req.user.id;
  await pauseRequest.save();

  // Pause the subscription and decrement remaining days
  const subscription = await Subscription.findById(pauseRequest.subscriptionId);
  if (subscription && subscription.status === 'ACTIVE') {
    subscription.status = 'PAUSED';
    if (subscription.remainingPauseDays > 0) {
      subscription.remainingPauseDays -= 1;
    }
    await subscription.save();
  }

  return res.status(200).json(formatResponse('Pause request approved.', pauseRequest));
});

const rejectPauseRequest = asyncWrapper(async (req, res) => {
  const pauseRequest = await PauseRequest.findById(req.params.id);
  if (!pauseRequest) throw new NotFoundError('Pause request');
  if (pauseRequest.status !== 'PENDING') throw new ValidationError('Only pending requests can be rejected.');

  pauseRequest.status = 'REJECTED';
  pauseRequest.approvedBy = req.user.id;
  await pauseRequest.save();

  return res.status(200).json(formatResponse('Pause request rejected.', pauseRequest));
});

// --- Areas ---
const getAreas = asyncWrapper(async (req, res) => {
  const areas = await Area.find().populate('zoneId', 'name code');
  return res.status(200).json(formatResponse('Areas listed successfully.', areas));
});

const createArea = asyncWrapper(async (req, res) => {
  const { name, center, radiusKm, status, zoneId } = req.body;
  const area = await Area.create({
    name,
    center: { type: 'Point', coordinates: center.coordinates },
    radiusKm,
    status: status || 'ACTIVE',
    zoneId: zoneId || undefined,
  });
  return res.status(201).json(formatResponse('Area created successfully.', area));
});

const updateArea = asyncWrapper(async (req, res) => {
  const area = await Area.findById(req.params.id);
  if (!area) throw new NotFoundError('Area');

  const { name, center, radiusKm, status, zoneId } = req.body;
  if (name !== undefined) area.name = name;
  if (center !== undefined) {
    area.center = { type: 'Point', coordinates: center.coordinates };
  }
  if (radiusKm !== undefined) area.radiusKm = radiusKm;
  if (status !== undefined) area.status = status;
  if (zoneId !== undefined) area.zoneId = zoneId || null;

  await area.save();
  return res.status(200).json(formatResponse('Area updated successfully.', area));
});

const deleteArea = asyncWrapper(async (req, res) => {
  const area = await Area.findById(req.params.id);
  if (!area) throw new NotFoundError('Area');
  area.isDeleted = true;
  await area.save();
  // Remove area assignment from all drivers in this area
  await Driver.updateMany({ areaId: area._id }, { $unset: { areaId: 1 } });
  return res.status(200).json(formatResponse('Area deleted successfully.'));
});

// --- Zones (scalable grouping of areas; drivers belong to a zone) ---
async function nextZoneCode() {
  const last = await Zone.findOne({ code: /^Z\d+$/ }).sort({ code: -1 }).select('code').lean();
  let n = 1;
  if (last?.code) {
    const parsed = parseInt(last.code.replace('Z', ''), 10);
    if (!Number.isNaN(parsed)) n = parsed + 1;
  }
  return `Z${n}`;
}

const getZones = asyncWrapper(async (req, res) => {
  const zones = await Zone.find().sort({ code: 1 }).lean();
  // Enrich each zone with its area count and driver count for the admin UI.
  const [areaCounts, driverCounts] = await Promise.all([
    Area.aggregate([{ $match: { isDeleted: false, zoneId: { $ne: null } } }, { $group: { _id: '$zoneId', count: { $sum: 1 } } }]),
    Driver.aggregate([{ $match: { isDeleted: false, zoneId: { $ne: null } } }, { $group: { _id: '$zoneId', count: { $sum: 1 } } }]),
  ]);
  const areaMap = new Map(areaCounts.map((r) => [r._id?.toString(), r.count]));
  const driverMap = new Map(driverCounts.map((r) => [r._id?.toString(), r.count]));
  const enriched = zones.map((z) => ({
    ...z,
    areaCount: areaMap.get(z._id.toString()) || 0,
    driverCount: driverMap.get(z._id.toString()) || 0,
  }));
  return res.status(200).json(formatResponse('Zones listed successfully.', enriched));
});

const createZone = asyncWrapper(async (req, res) => {
  const { name, description, status, code } = req.body;
  const zone = await Zone.create({
    name,
    description: description || '',
    status: status || 'ACTIVE',
    code: code || (await nextZoneCode()),
  });
  return res.status(201).json(formatResponse('Zone created successfully.', zone));
});

const updateZone = asyncWrapper(async (req, res) => {
  const zone = await Zone.findById(req.params.id);
  if (!zone) throw new NotFoundError('Zone');
  const { name, description, status } = req.body;
  if (name !== undefined) zone.name = name;
  if (description !== undefined) zone.description = description;
  if (status !== undefined) zone.status = status;
  await zone.save();
  return res.status(200).json(formatResponse('Zone updated successfully.', zone));
});

const deleteZone = asyncWrapper(async (req, res) => {
  const zone = await Zone.findById(req.params.id);
  if (!zone) throw new NotFoundError('Zone');
  zone.isDeleted = true;
  await zone.save();
  // Detach the zone from its areas and drivers (keep the records themselves).
  await Area.updateMany({ zoneId: zone._id }, { $unset: { zoneId: 1 } });
  await Driver.updateMany({ zoneId: zone._id }, { $unset: { zoneId: 1 } });
  return res.status(200).json(formatResponse('Zone deleted successfully.'));
});

// Assign a set of areas to a zone (bulk). areaIds not listed keep their zone.
const assignAreasToZone = asyncWrapper(async (req, res) => {
  const zone = await Zone.findById(req.params.id);
  if (!zone) throw new NotFoundError('Zone');
  const { areaIds } = req.body;
  if (!Array.isArray(areaIds)) throw new ValidationError('areaIds must be an array.');
  await Area.updateMany({ _id: { $in: areaIds } }, { $set: { zoneId: zone._id } });
  return res.status(200).json(formatResponse('Areas assigned to zone.', { zoneId: zone._id, assigned: areaIds.length }));
});

// --- Corporate accounts (admin provisioning) ---
// Admin creates the company account (phone + password, like Driver); the
// corporate contact then logs in through the corporate portal and manages
// their own employee roster from there.
const getCorporates = asyncWrapper(async (req, res) => {
  const corporates = await Corporate.find()
    .populate('userId', 'phone status')
    .populate('assignedDriverId', 'name vehicleNumber')
    .sort({ createdAt: -1 })
    .lean();
  const employeeCounts = await Customer.aggregate([
    { $match: { isDeleted: false, corporateId: { $ne: null } } },
    { $group: { _id: '$corporateId', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(employeeCounts.map((r) => [r._id?.toString(), r.count]));
  const enriched = corporates.map((c) => ({ ...c, employeeCount: countMap.get(c._id.toString()) || 0 }));
  return res.status(200).json(formatResponse('Corporate accounts listed successfully.', enriched));
});

const getCorporateById = asyncWrapper(async (req, res) => {
  const corporate = await Corporate.findById(req.params.id)
    .populate('userId', 'phone status')
    .populate('assignedDriverId', 'name vehicleNumber');
  if (!corporate) throw new NotFoundError('Corporate account');
  return res.status(200).json(formatResponse('Corporate account retrieved.', corporate));
});

const getCorporateJoinRequests = asyncWrapper(async (req, res) => {
  const filter = {};
  if (['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(req.query.status)) {
    filter.status = req.query.status;
  }
  const requests = await CorporateJoinRequest.find(filter)
    .populate('corporateId', 'companyName status')
    .populate({ path: 'customerId', select: 'name userId corporateId', populate: { path: 'userId', select: 'phone' } })
    .sort({ createdAt: -1 });
  return res.status(200).json(formatResponse('Corporate join requests listed successfully.', requests));
});

const createCorporate = asyncWrapper(async (req, res) => {
  const { phone, password, companyName, contactPerson, billingEmail, gstNumber, address, employeeLimit } = req.body;

  if (!password) throw new ValidationError('Password is required');

  const existingUser = await User.findOne({ phone });
  if (existingUser) throw new ValidationError('Phone number already registered');

  const hashedPassword = await hashPassword(password);
  const user = await User.create({ phone, password: hashedPassword, role: 'Corporate', status: 'ACTIVE' });

  const corporate = await Corporate.create({
    userId: user._id,
    companyName,
    contactPerson: contactPerson || undefined,
    billingEmail: billingEmail || undefined,
    gstNumber: gstNumber || undefined,
    address: address || undefined,
    employeeLimit: employeeLimit || 50,
    // Admin creating the account directly is itself the approval — unlike a
    // company's own self-registration, which starts PENDING.
    status: 'ACTIVE',
    reviewedAt: new Date(),
    reviewedBy: req.user.id,
  });

  return res.status(201).json(formatResponse('Corporate account created successfully.', corporate));
});

const updateCorporate = asyncWrapper(async (req, res) => {
  const { companyName, contactPerson, billingEmail, gstNumber, address, employeeLimit, status, password } = req.body;
  const corporate = await Corporate.findById(req.params.id);
  if (!corporate) throw new NotFoundError('Corporate account');

  if (companyName !== undefined) corporate.companyName = companyName;
  if (contactPerson !== undefined) corporate.contactPerson = contactPerson;
  if (billingEmail !== undefined) corporate.billingEmail = billingEmail;
  if (gstNumber !== undefined) corporate.gstNumber = gstNumber;
  if (address !== undefined) corporate.address = address;
  if (employeeLimit !== undefined) corporate.employeeLimit = employeeLimit;
  if (status !== undefined) corporate.status = status;
  await corporate.save();

  if (password) {
    const user = await User.findById(corporate.userId);
    if (user) {
      user.password = await hashPassword(password);
      await user.save();
    }
  }

  return res.status(200).json(formatResponse('Corporate account updated successfully.', corporate));
});

const deleteCorporate = asyncWrapper(async (req, res) => {
  const corporate = await Corporate.findById(req.params.id);
  if (!corporate) throw new NotFoundError('Corporate account');

  corporate.isDeleted = true;
  corporate.deletedAt = new Date();
  corporate.deletedBy = req.user.id;
  await corporate.save();

  const user = await User.findById(corporate.userId);
  if (user) {
    user.isDeleted = true;
    await user.save();
  }

  return res.status(200).json(formatResponse('Corporate account deleted successfully.'));
});

/**
 * POST /admin/corporates/:id/approve
 * Approve a PENDING self-registered corporate account so it can sign in.
 * Body (optional): { employeeLimit } — set the agreed seat count at approval time.
 */
const approveCorporate = asyncWrapper(async (req, res) => {
  const corporate = await Corporate.findById(req.params.id);
  if (!corporate) throw new NotFoundError('Corporate account');
  if (corporate.status !== 'PENDING') {
    throw new ValidationError(`Only pending accounts can be approved (current status: ${corporate.status}).`);
  }

  corporate.status = 'ACTIVE';
  corporate.reviewedAt = new Date();
  corporate.reviewedBy = req.user.id;
  if (req.body?.employeeLimit) corporate.employeeLimit = req.body.employeeLimit;
  await corporate.save();

  return res.status(200).json(formatResponse('Corporate account approved.', corporate));
});

/**
 * POST /admin/corporates/:id/reject
 * Reject a PENDING self-registered corporate account. Body: { reason? }.
 */
const rejectCorporate = asyncWrapper(async (req, res) => {
  const corporate = await Corporate.findById(req.params.id);
  if (!corporate) throw new NotFoundError('Corporate account');
  if (corporate.status !== 'PENDING') {
    throw new ValidationError(`Only pending accounts can be rejected (current status: ${corporate.status}).`);
  }

  corporate.status = 'REJECTED';
  corporate.reviewedAt = new Date();
  corporate.reviewedBy = req.user.id;
  corporate.rejectionReason = req.body?.reason || undefined;
  await corporate.save();

  return res.status(200).json(formatResponse('Corporate account rejected.', corporate));
});

/**
 * POST /admin/corporates/:id/assign-driver
 * Assign the dedicated driver who will service this company's employees,
 * once the account is approved. Body: { driverId }.
 */
const assignDriverToCorporate = asyncWrapper(async (req, res) => {
  const corporate = await Corporate.findById(req.params.id);
  if (!corporate) throw new NotFoundError('Corporate account');
  if (corporate.status !== 'ACTIVE') {
    throw new ValidationError('Approve this corporate account before assigning a driver.');
  }

  const { driverId } = req.body;
  if (!driverId) throw new ValidationError('driverId is required.');
  const driver = await Driver.findById(driverId);
  if (!driver) throw new NotFoundError('Driver');

  corporate.assignedDriverId = driver._id;
  corporate.assignedDriverAt = new Date();
  await corporate.save();

  return res.status(200).json(formatResponse('Driver assigned to corporate account.', corporate));
});

module.exports = {
  getAnalytics,
  getDashboard,
  getDrivers,
  exportDrivers,
  getDriverById,
  createDriver,
  updateDriver,
  deleteDriver,
  getCustomers,
  getCustomerById,
  createCustomer,
  updateCustomer,
  deleteCustomer,
  banCustomer,
  getTrips,
  getTripById,
  createTrip,
  updateTrip,
  deleteTrip,
  reassignTrip,
  getRoutes,
  createRoute,
  updateRoute,
  deleteRoute,
  getOperationalExceptions,
  resolveOperationalException,
  getPlans,
  createPlan,
  updatePlan,
  deletePlan,
  getSubscriptions,
  createSubscription,
  updateSubscription,
  pauseSubscription,
  resumeSubscription,
  cancelSubscription,
  getSettings,
  updateSettings,
  getProfile,
  updateProfile,
  getPauseRequests,
  approvePauseRequest,
  rejectPauseRequest,
  getAreas,
  createArea,
  updateArea,
  deleteArea,
  getZones,
  createZone,
  updateZone,
  deleteZone,
  assignAreasToZone,
  getCorporates,
  getCorporateById,
  getCorporateJoinRequests,
  createCorporate,
  updateCorporate,
  deleteCorporate,
  approveCorporate,
  rejectCorporate,
  assignDriverToCorporate,
};
