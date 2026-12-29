const Driver = require('../models/Driver');
const ShuttleTicket = require('../models/ShuttleTicket');
const Customer = require('../models/Customer');
const { emitToUser } = require('../config/socket');

async function boardTicketByScan(driverUserId, code) {
  if (typeof code !== 'string' || !/^UC[0-9A-F]{12}$/.test(code)) return { success: false, reason: 'Invalid ticket QR code.' };
  const driver = await Driver.findOne({ userId: driverUserId, status: 'ACTIVE' }).select('_id routeId').lean();
  if (!driver?.routeId) return { success: false, reason: 'No shuttle route is assigned to your account.' };
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const ticket = await ShuttleTicket.findOne({ ticketCode: code, routeId: driver.routeId, travelDate: today, status: 'CONFIRMED' });
  if (!ticket) return { success: false, reason: 'Ticket is invalid for your route or for today.' };
  const alreadyBoarded = Boolean(ticket.boardedAt);
  if (!alreadyBoarded) {
    const boarded = await ShuttleTicket.findOneAndUpdate(
      { _id: ticket._id, boardedAt: { $exists: false } },
      { $set: { boardedAt: new Date() } }, { new: true }
    );
    if (!boarded) return { success: true, alreadyBoarded: true, passenger: { name: ticket.passengerName, pickup: ticket.fromStopName, drop: ticket.toStopName, status: 'BOARDED' } };
    const customer = await Customer.findById(ticket.customerId).select('userId').lean();
    if (customer?.userId) emitToUser('customer', customer.userId.toString(), 'shuttle:boarded', { ticketId: ticket._id.toString(), message: 'Shuttle boarding confirmed.' });
  }
  return { success: true, alreadyBoarded, passenger: { name: ticket.passengerName, pickup: ticket.fromStopName, drop: ticket.toStopName, status: 'BOARDED' } };
}

module.exports = { boardTicketByScan };
