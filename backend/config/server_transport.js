// Selects HTTP by default and HTTPS when a local certificate pair is configured.
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');

function createApplicationServer(app, keyPath = process.env.HTTPS_KEY_PATH, certPath = process.env.HTTPS_CERT_PATH) {
  if (Boolean(keyPath) !== Boolean(certPath)) {
    throw new Error('HTTPS_KEY_PATH and HTTPS_CERT_PATH must be configured together.');
  }
  if (!keyPath) return { server: http.createServer(app), protocol: 'http' };

  return {
    server: https.createServer({
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    }, app),
    protocol: 'https',
  };
}

module.exports = { createApplicationServer };
