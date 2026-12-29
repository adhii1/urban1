#!/usr/bin/env node
/** Run the customer preview and API against a local MongoDB instance. */
const { MongoMemoryServer } = require('mongodb-memory-server');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dbPath = path.join(root, 'db_data', 'local-preview');
fs.mkdirSync(dbPath, { recursive: true });

const children = [];
let mongo;
let stopping = false;

async function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  await mongo?.stop();
  process.exit(0);
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);

async function main() {
  mongo = await MongoMemoryServer.create({
    instance: { port: 27017, dbPath, storageEngine: 'wiredTiger' },
  });
  console.log('Local MongoDB ready on port 27017');

  const api = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'development', PORT: '4000', MONGODB_URI: mongo.getUri('urban-commuto') },
    stdio: 'inherit',
  });
  children.push(api);

  const client = spawn('npm', ['--prefix', 'client', 'run', 'dev', '--', '-p', '3000'], {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'development' },
    stdio: 'inherit',
  });
  children.push(client);

  api.on('exit', (code) => { if (!stopping) { console.error(`API exited (${code})`); stop(); } });
  client.on('exit', (code) => { if (!stopping) { console.error(`Customer app exited (${code})`); stop(); } });
}

main().catch((error) => { console.error(error); process.exit(1); });
