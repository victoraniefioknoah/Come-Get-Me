// Parses the reverse-proxy trust setting shared by Express and deployment checks.
function getTrustProxySetting(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const setting = value.trim();
  if (/^\d+$/.test(setting)) return Number(setting);
  if (/^(true|yes)$/i.test(setting)) return 1;
  if (/^(false|no)$/i.test(setting)) return false;
  return setting;
}

module.exports = { getTrustProxySetting };
