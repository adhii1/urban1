const mongoose = require('mongoose');

const walletCreditSchema = new mongoose.Schema({
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
  amount: { type: Number, required: true, min: 1, max: 50000 },
  source: { type: String, enum: ['DEMO_TOP_UP'], default: 'DEMO_TOP_UP' },
}, { timestamps: true });

module.exports = mongoose.model('WalletCredit', walletCreditSchema);
