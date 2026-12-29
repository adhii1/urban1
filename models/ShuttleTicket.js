const mongoose = require('mongoose');

const shuttleTicketSchema = new mongoose.Schema({
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
  routeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Route', required: true },
  passSubscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subscription' },
  bookingGroupId: { type: String, required: true, index: true },
  ticketCode: { type: String, required: true, unique: true },
  travelDate: { type: String, required: true },
  departureTime: { type: String, required: true },
  direction: { type: String, enum: ['OUTBOUND', 'RETURN'], required: true },
  fromStopId: { type: String, required: true },
  toStopId: { type: String, required: true },
  fromStopName: { type: String, required: true },
  toStopName: { type: String, required: true },
  seatNumber: { type: Number, required: true, min: 1, max: 16 },
  passengerName: { type: String, required: true },
  passengerPhone: { type: String, required: true },
  fare: { type: Number, required: true },
  status: { type: String, enum: ['CONFIRMED', 'CANCELLED'], default: 'CONFIRMED' },
  boardedAt: { type: Date },
}, { timestamps: true });

shuttleTicketSchema.index(
  { routeId: 1, travelDate: 1, departureTime: 1, direction: 1, seatNumber: 1 },
  { unique: true, partialFilterExpression: { status: 'CONFIRMED' } }
);

module.exports = mongoose.model('ShuttleTicket', shuttleTicketSchema);
