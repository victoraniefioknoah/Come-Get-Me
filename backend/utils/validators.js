// Validates credentials before any account data is written.
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateCredentials(mode) {
  return function credentialsValidator(req, res, next) {
    const {
      name, email, password, termsAccepted, gender, genderShown, ethnicity, birthDate,
      country, region, city, postalCode,
    } = req.body || {};
    if (typeof email !== 'string' || !emailPattern.test(email.trim()) || email.length > 254) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    const passwordValidForLogin = typeof password === 'string'
      && password.length >= 8 && password.length <= 128;
    if (!passwordValidForLogin) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    }
    if (mode === 'register' && (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 60)) {
      return res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
    }
    if (mode === 'register') {
      const emailName = email.trim().toLowerCase().split('@')[0];
      const strongPassword = password.length <= 50
        && Buffer.byteLength(password, 'utf8') <= 72
        && /[a-z]/.test(password)
        && /[A-Z]/.test(password)
        && /\d/.test(password)
        && /[^A-Za-z0-9\s]/.test(password)
        && !/\s/.test(password)
        && (emailName.length < 3 || !password.toLowerCase().includes(emailName));
      if (!strongPassword) {
        return res.status(400).json({ error: 'Choose a password with 8–50 characters, upper- and lowercase letters, a number, a symbol, no spaces, and no part of your email name.' });
      }
      if (termsAccepted !== true) {
        return res.status(400).json({ error: 'Accept the Terms and Privacy Policy before creating an account.' });
      }
      const validGenders = new Set([
        'Man', 'Woman', 'Cis woman', 'Trans woman', 'Cis man', 'Trans man', 'Non-binary', 'Another identity',
      ]);
      if (typeof gender !== 'string' || !validGenders.has(gender)) {
        return res.status(400).json({ error: 'Choose a gender identity to continue.' });
      }
      if (genderShown !== undefined && typeof genderShown !== 'boolean') {
        return res.status(400).json({ error: 'Choose whether your gender appears on your profile.' });
      }
      if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
        return res.status(400).json({ error: 'Enter a valid date of birth.' });
      }
      const birthday = new Date(`${birthDate}T00:00:00.000Z`);
      if (!Number.isFinite(birthday.getTime()) || birthday.toISOString().slice(0, 10) !== birthDate) {
        return res.status(400).json({ error: 'Enter a valid date of birth.' });
      }
      const today = new Date();
      const age = today.getUTCFullYear() - birthday.getUTCFullYear()
        - (today.getUTCMonth() < birthday.getUTCMonth()
          || (today.getUTCMonth() === birthday.getUTCMonth()
            && today.getUTCDate() < birthday.getUTCDate()) ? 1 : 0);
      if (age < 18 || age > 100) {
        return res.status(400).json({ error: 'You need to be between 18 and 100 to join.' });
      }
      if (country !== undefined && (typeof country !== 'string' || country.trim().length > 100)) {
        return res.status(400).json({ error: 'Country must be 100 characters or fewer.' });
      }
      if (city !== undefined && (typeof city !== 'string' || city.trim().length > 100)) {
        return res.status(400).json({ error: 'City or town must be 100 characters or fewer.' });
      }
      if (typeof city !== 'string' || !city.trim()) {
        return res.status(400).json({ error: 'Enter your city or town to find nearby compatible members.' });
      }
      if (region !== undefined && (typeof region !== 'string' || region.trim().length > 100)) {
        return res.status(400).json({ error: 'State, province, or region must be 100 characters or fewer.' });
      }
      if (postalCode !== undefined && (typeof postalCode !== 'string' || postalCode.trim().length > 20)) {
        return res.status(400).json({ error: 'Postal code must be 20 characters or fewer.' });
      }
      if (ethnicity !== undefined
        && (typeof ethnicity !== 'string' || ethnicity.length > 60)) {
        return res.status(400).json({ error: 'Your background answer must be 60 characters or fewer.' });
      }
    }
    next();
  };
}

module.exports = { validateCredentials };
