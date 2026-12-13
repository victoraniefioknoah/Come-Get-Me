// Restricts credentialed cross-origin requests to the configured browser origin.
function getCorsOptions() {
  return {
    origin: process.env.CLIENT_ORIGIN || false,
    credentials: true,
  };
}

module.exports = { getCorsOptions };
