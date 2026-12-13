// Starts the application services and closes database and inference resources cleanly.
require('dotenv').config();

const os = require('node:os');
const mongoose = require('mongoose');
const app = require('./backend/app');
const { connectDatabase } = require('./backend/config/database');
const { validateEnvironment } = require('./backend/config/environment');
const { createApplicationServer } = require('./backend/config/server_transport');
const { createChatSocket } = require('./backend/sockets/chat_socket');
const { ensureIdentityEvidenceIndexes } = require('./backend/services/identity_evidence_service');
const { closeIdentityAnalysis } = require('./backend/services/identity_analysis_service');
const { ensureLocalDevelopmentAdmin } = require('./backend/services/local_admin_service');

const port = Number(process.env.PORT) || 3000;
let server;
let io;
let protocol;

async function start() {
  validateEnvironment();
  ({ server, protocol } = createApplicationServer(app));
  io = createChatSocket(server);
  app.set('io', io);
  if (process.env.NODE_ENV !== 'test') {
    await connectDatabase();
    await ensureLocalDevelopmentAdmin();
    // Keep prior submissions while allowing one pending attempt per member.
    await ensureIdentityEvidenceIndexes();
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`Local: ${protocol}://localhost:${port}`);

    const addresses = [];
    for (const networkAddresses of Object.values(os.networkInterfaces())) {
      if (!networkAddresses) continue;
      for (const address of networkAddresses) {
        if (address.family === 'IPv4' && !address.internal) {
          addresses.push(address.address);
        }
      }
    }

    for (const address of new Set(addresses)) {
      console.log(`Phone: ${protocol}://${address}:${port}`);
    }
  });
}

start().catch((error) => {
  console.error('Unable to start the application:', error.message);
  process.exitCode = 1;
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (!io) return;
  io.close(async () => {
    try {
      await closeIdentityAnalysis();
    } catch (error) {
      console.error('Unable to close identity analysis resources:', error.message);
      process.exitCode = 1;
    }
    try {
      await mongoose.disconnect();
    } catch (error) {
      console.error('Unable to close the MongoDB connection:', error.message);
      process.exitCode = 1;
    }
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
