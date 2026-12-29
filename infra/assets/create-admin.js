// Create the first admin account if none exists. Run on the instance from the
// active release so it uses the app's own models and .env.prod:
//   cd /opt/torqq/current && NODE_ENV=production node /opt/torqq/bin/create-admin.js <phone>
// Prints a random password once. Does nothing if an Admin user already exists.
const path = require('path');
const crypto = require('crypto');

const root = process.cwd();
const config = require(path.join(root, 'config/config'));
const mongoose = require(path.join(root, 'node_modules/mongoose'));
const bcrypt = require(path.join(root, 'node_modules/bcryptjs'));
const User = require(path.join(root, 'models/User'));
const Admin = require(path.join(root, 'models/Admin'));

(async () => {
  const phone = process.argv[2] || '9000000001';
  await mongoose.connect(config.mongoose.url);
  const existing = await User.findOne({ role: 'Admin' });
  if (existing) {
    console.log(`Admin already exists (phone ${existing.phone}); nothing to do.`);
  } else {
    const password = crypto.randomBytes(12).toString('base64url');
    const user = await User.create({
      phone,
      password: await bcrypt.hash(password, 10),
      role: 'Admin',
      status: 'ACTIVE',
      hasCustomPassword: true,
    });
    await Admin.create({
      userId: user._id,
      name: 'Admin',
      permissions: ['MANAGE_DRIVERS', 'MANAGE_SETTINGS', 'APPROVE_PAYOUTS'],
      role: 'Super Admin',
    });
    console.log(`ADMIN_CREATED phone=${phone} password=${password}`);
  }
  await mongoose.disconnect();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
