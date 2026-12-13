// Signs the expiring JWT used to establish a member's session cookie.
const jwt = require('jsonwebtoken');

function generateToken(userId) {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required to sign tokens.');
  return jwt.sign({ sub: userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

module.exports = { generateToken };
