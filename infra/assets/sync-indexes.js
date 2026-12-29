// Build every index declared in the Mongoose models. Production runs with
// autoIndex: false, so a fresh (or freshly seeded) database has none of them,
// including the 2dsphere indexes that $near / $geoWithin queries require.
// Additive only: createIndexes() never drops anything.
//   cd /opt/torqq/current && NODE_ENV=production node /opt/torqq/bin/sync-indexes.js
const fs = require('fs');
const path = require('path');

const root = process.cwd();
const config = require(path.join(root, 'config/config'));
const mongoose = require(path.join(root, 'node_modules/mongoose'));

(async () => {
  await mongoose.connect(config.mongoose.url);
  const modelsDir = path.join(root, 'models');
  for (const file of fs.readdirSync(modelsDir).filter((f) => f.endsWith('.js'))) {
    require(path.join(modelsDir, file));
  }
  for (const name of mongoose.modelNames()) {
    const model = mongoose.model(name);
    try {
      await model.createIndexes();
      const count = (await model.collection.indexes()).length;
      console.log(`indexes ok  ${name} (${count})`);
    } catch (err) {
      console.log(`indexes ERR ${name}: ${err.message}`);
      process.exitCode = 1;
    }
  }
  await mongoose.disconnect();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
