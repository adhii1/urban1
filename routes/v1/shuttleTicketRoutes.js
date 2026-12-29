const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const authenticate = require('../../middleware/authMiddleware');
const authorize = require('../../middleware/roleMiddleware');
const Customer = require('../../models/Customer');
const Driver = require('../../models/Driver');
const Route = require('../../models/Route');
const ShuttleTicket = require('../../models/ShuttleTicket');
const Subscription = require('../../models/Subscription');

const router = express.Router();
router.use(authenticate, authorize('Customer'));

// Local service timetable. All availability and prices are decided here, never by the client.
const TIMES = ['07:30', '08:00', '08:30'];
const SEATS = 16;
const FARE = 80;
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const dateValid = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && value >= new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const departureFuture = (date, time) => Date.parse(`${date}T${time}:00+05:30`) > Date.now();

router.get('/routes', async (req, res, next) => {
  try {
    const routes = await Route.find({ status: 'ACTIVE' }).select('name startLocation endLocation stops').lean();
    res.json({ success: true, data: routes.filter((route) => route.stops?.length >= 2) });
  } catch (error) { next(error); }
});

router.get('/departures', async (req, res, next) => {
  try {
    const { routeId, date, direction = 'OUTBOUND' } = req.query;
    if (!mongoose.isValidObjectId(routeId) || !dateValid(date) || !['OUTBOUND', 'RETURN'].includes(direction)) {
      return fail(res, 400, 'Choose a valid route, direction, and current or future date.');
    }
    const route = await Route.findOne({ _id: routeId, status: 'ACTIVE' });
    if (!route) return fail(res, 404, 'Route is no longer available.');
    const tickets = await ShuttleTicket.find({ routeId, travelDate: date, direction, status: 'CONFIRMED' })
      .select('departureTime seatNumber').lean();
    const departures = TIMES.map((time) => ({
      time, fare: FARE, capacity: SEATS,
      departed: !departureFuture(date, time),
      takenSeats: tickets.filter((ticket) => ticket.departureTime === time).map((ticket) => ticket.seatNumber),
    }));
    res.json({ success: true, data: { route, departures } });
  } catch (error) { next(error); }
});

router.post('/tickets', async (req, res, next) => {
  try {
    const { routeId, travelDate, departureTime, fromStopId, toStopId, seatNumber, passengerName, passengerPhone, returnDate, returnDepartureTime } = req.body || {};
    const roundTrip = Boolean(returnDate);
    if (!mongoose.isValidObjectId(routeId) || !dateValid(travelDate) || !TIMES.includes(departureTime) || !departureFuture(travelDate, departureTime)
      || (roundTrip && (!dateValid(returnDate) || returnDate < travelDate || !TIMES.includes(returnDepartureTime)
        || (returnDate === travelDate && returnDepartureTime <= departureTime)))
      || (roundTrip && !departureFuture(returnDate, returnDepartureTime))
      || !Number.isInteger(seatNumber) || seatNumber < 1 || seatNumber > SEATS
      || typeof passengerName !== 'string' || !passengerName.trim() || passengerName.length > 100
      || typeof passengerPhone !== 'string' || !/^\d{10}$/.test(passengerPhone)) {
      return fail(res, 400, 'Check the date, departure, seat, and passenger details.');
    }
    const route = await Route.findOne({ _id: routeId, status: 'ACTIVE' });
    if (!route) return fail(res, 404, 'Route is no longer available.');
    const ordered = [...route.stops].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    const from = ordered.find((stop) => stop.stopId === fromStopId);
    const to = ordered.find((stop) => stop.stopId === toStopId);
    if (!from || !to || from.sequenceOrder >= to.sequenceOrder) {
      return fail(res, 400, 'Choose stops in the direction of travel.');
    }
    const requests = [{ travelDate, departureTime, direction: 'OUTBOUND', from, to }];
    if (roundTrip) requests.push({ travelDate: returnDate, departureTime: returnDepartureTime, direction: 'RETURN', from: to, to: from });
    for (const request of requests) {
      const existing = await ShuttleTicket.exists({ routeId, travelDate: request.travelDate, departureTime: request.departureTime, direction: request.direction, seatNumber, status: 'CONFIRMED' });
      if (existing) return fail(res, 409, `Seat ${seatNumber} is taken on ${request.travelDate}. Choose another seat.`);
    }
    let customer = await Customer.findOne({ userId: req.user.id });
    if (!customer) return fail(res, 404, 'Customer profile not found.');
    const latestDate = returnDate || travelDate;
    const pass = await Subscription.findOne({
      customerId: customer._id, subscriptionType: 'SHUTTLE', isPass: true,
      status: 'ACTIVE', startDate: { $lte: new Date(`${travelDate}T00:00:00Z`) },
      endDate: { $gt: new Date(`${latestDate}T00:00:00Z`) },
    }).sort({ endDate: 1 });
    const amount = pass ? 0 : FARE * requests.length;
    if (amount) {
      customer = await Customer.findOneAndUpdate(
        { _id: customer._id, walletBalance: { $gte: amount } },
        { $inc: { walletBalance: -amount } }, { new: true }
      );
      if (!customer) return fail(res, 402, `Add ₹${amount} to your wallet to book this ticket.`);
    }
    const bookingGroupId = crypto.randomUUID();
    try {
      const tickets = await ShuttleTicket.insertMany(requests.map((request) => ({
        customerId: customer._id, routeId, bookingGroupId, passSubscriptionId: pass?._id,
        ticketCode: `UC${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        travelDate: request.travelDate, departureTime: request.departureTime, direction: request.direction,
        fromStopId: request.from.stopId, toStopId: request.to.stopId,
        fromStopName: request.from.stopName, toStopName: request.to.stopName, seatNumber,
        passengerName: passengerName.trim(), passengerPhone, fare: pass ? 0 : FARE,
      })));
      return res.status(201).json({ success: true, message: 'Shuttle seat booked.', data: { tickets, amount } });
    } catch (error) {
      await ShuttleTicket.deleteMany({ bookingGroupId });
      if (amount) await Customer.updateOne({ _id: customer._id }, { $inc: { walletBalance: amount } });
      if (error.code === 11000) return fail(res, 409, 'That seat was just taken. Choose another seat.');
      throw error;
    }
  } catch (error) { next(error); }
});

router.get('/tickets', async (req, res, next) => {
  try {
    const customer = await Customer.findOne({ userId: req.user.id }).select('_id');
    const tickets = customer ? await ShuttleTicket.find({ customerId: customer._id }).sort({ travelDate: -1, departureTime: -1 }).limit(50).lean() : [];
    res.json({ success: true, data: tickets });
  } catch (error) { next(error); }
});

router.get('/tickets/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'Ticket not found.');
    const customer = await Customer.findOne({ userId: req.user.id }).select('_id');
    const ticket = customer && await ShuttleTicket.findOne({ _id: req.params.id, customerId: customer._id }).lean();
    if (!ticket) return fail(res, 404, 'Ticket not found.');
    res.json({ success: true, data: ticket });
  } catch (error) { next(error); }
});

router.get('/tickets/:id/tracking', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'Ticket not found.');
    const customer = await Customer.findOne({ userId: req.user.id }).select('_id');
    const ticket = customer && await ShuttleTicket.findOne({ _id: req.params.id, customerId: customer._id }).lean();
    if (!ticket) return fail(res, 404, 'Ticket not found.');
    const route = await Route.findById(ticket.routeId).lean();
    const driver = await Driver.findOne({ routeId: ticket.routeId, status: 'ACTIVE', isOnline: true })
      .select('name vehicleNumber currentLocation updatedAt').lean();
    const from = route?.stops?.find((stop) => stop.stopId === ticket.fromStopId);
    const to = route?.stops?.find((stop) => stop.stopId === ticket.toStopId);
    res.json({ success: true, data: {
      live: Boolean(driver?.currentLocation?.coordinates?.length === 2),
      driver: driver ? { name: driver.name, vehicleNumber: driver.vehicleNumber, coordinates: driver.currentLocation.coordinates, updatedAt: driver.updatedAt } : null,
      pickup: from?.location?.coordinates || null,
      drop: to?.location?.coordinates || null,
    } });
  } catch (error) { next(error); }
});

module.exports = router;
