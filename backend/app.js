// Configures secure API routing and serves the frontend application.
const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const cors = require('cors');
const authRoutes = require('./routes/auth_routes');
const profileRoutes = require('./routes/profile_routes');
const discoverRoutes = require('./routes/discover_routes');
const nearbyRoutes = require('./routes/nearby_routes');
const matchRoutes = require('./routes/match_routes');
const messageRoutes = require('./routes/message_routes');
const feedRoutes = require('./routes/feed_routes');
const interestRoutes = require('./routes/interest_routes');
const adminRoutes = require('./routes/admin_routes');
const safetyRoutes = require('./routes/safety_routes');
const contactRoutes = require('./routes/contact_routes');
const locationRoutes = require('./routes/location_routes');
const notificationRoutes = require('./routes/notification_routes');
const { apiLimiter } = require('./middleware/rate_limit_middleware');
const { errorHandler, notFoundHandler } = require('./middleware/error_middleware');
const {
  requirePageAuth,
  requireAdminPage,
  requireCompleteProfile,
} = require('./middleware/auth_middleware');
const { getCorsOptions } = require('./config/cors');
const { getTrustProxySetting } = require('./config/proxy');
const PlatformSetting = require('./models/platform_setting');
const { version: appVersion } = require('../package.json');

const app = express();
const publicDirectory = path.join(__dirname, '..', 'frontend');
// Development trusts only the direct socket; production must specify its actual proxy chain.
const trustProxySetting = process.env.NODE_ENV === 'production'
  ? getTrustProxySetting(process.env.TRUST_PROXY)
  : 0;
app.set('trust proxy', trustProxySetting);

app.get('/favicon.ico', (req, res) => {
  res.type('image/svg+xml').send(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
      + '<defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#fff"/>'
      + '<stop offset="1" stop-color="#f6f3ff"/></linearGradient></defs>'
      + '<circle cx="32" cy="32" r="29" fill="url(#g)" stroke="#A48AFB"/>'
      + '<text x="12" y="41" fill="#29231F" font-family="Georgia,serif" font-size="29" font-weight="600">c</text>'
      + '<text x="27" y="34" fill="#7560C9" font-family="Arial,sans-serif" font-size="10" font-weight="700">&amp;</text>'
      + '<text x="38" y="41" fill="#29231F" font-family="Georgia,serif" font-size="29" font-weight="600">g</text>'
      + '<circle cx="52" cy="12" r="5" fill="#FFB3B3"/></svg>',
  );
});

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  next();
});
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'blob:', 'data:', 'https:'],
      scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
      frameSrc: ["'self'"],
      connectSrc: [
        "'self'",
        'ws:',
        'wss:',
      ],
      upgradeInsecureRequests: null,
    },
  },
}));
app.use(cors(getCorsOptions()));
const defaultJsonParser = express.json({ limit: '20kb' });
app.use((req, res, next) => {
  if (req.path === '/api/admin/website-copy' && req.method === 'PUT') return next();
  defaultJsonParser(req, res, next);
});
app.use(cookieParser());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'come-and-get-me' });
});
app.get('/api/platform/settings', async (req, res, next) => {
  try {
    const settings = await PlatformSetting.findOne({ key: 'default' }).select(
      'registrationEnabled discoveryEnabled feedEnabled chatEnabled soundEffectsEnabled showPhotoNavigationToMembers maintenanceMessage',
    ).lean();
    res.set('Cache-Control', 'no-store');
    res.json({
      settings: {
        registrationEnabled: settings ? settings.registrationEnabled !== false : true,
        discoveryEnabled: settings ? settings.discoveryEnabled !== false : true,
        feedEnabled: settings ? settings.feedEnabled !== false : true,
        chatEnabled: settings ? settings.chatEnabled !== false : true,
        soundEffectsEnabled: settings ? settings.soundEffectsEnabled !== false : true,
        showPhotoNavigationToMembers: settings ? settings.showPhotoNavigationToMembers !== false : true,
        maintenanceMessage: settings && settings.maintenanceMessage || '',
      },
    });
  } catch (error) {
    next(error);
  }
});
app.use('/api', apiLimiter);
app.get('/api/public/app-info', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ version: appVersion });
});
app.get('/api/website-copy', async (req, res, next) => {
  try {
    const settings = await PlatformSetting.findOne({ key: 'default' }).select('onboardingCopy').lean();
    const overrides = Array.isArray(settings && settings.onboardingCopy)
      ? settings.onboardingCopy.filter((item) => item
        && typeof item.source === 'string' && typeof item.value === 'string')
      : [];
    res.set('Cache-Control', 'no-store').json({ overrides });
  } catch (error) {
    next(error);
  }
});
app.use(['/api/discover', '/api/interests', '/api/nearby'], async (req, res, next) => {
  try {
    const settings = await PlatformSetting.findOne({ key: 'default' }).select('discoveryEnabled').lean();
    if (settings && settings.discoveryEnabled === false) {
      return res.status(503).json({ error: 'Discover is temporarily unavailable. Please try again later.' });
    }
    next();
  } catch (error) {
    next(error);
  }
});
app.use('/api/feed', async (req, res, next) => {
  try {
    const settings = await PlatformSetting.findOne({ key: 'default' }).select('feedEnabled').lean();
    if (settings && settings.feedEnabled === false) {
      return res.status(503).json({ error: 'The feed is temporarily unavailable. Please try again later.' });
    }
    next();
  } catch (error) {
    next(error);
  }
});
app.use('/api/messages', async (req, res, next) => {
  try {
    const settings = await PlatformSetting.findOne({ key: 'default' }).select('chatEnabled').lean();
    if (settings && settings.chatEnabled === false) {
      return res.status(503).json({ error: 'Messages are temporarily unavailable. Please try again later.' });
    }
    next();
  } catch (error) {
    next(error);
  }
});
app.use('/api/auth', authRoutes);
app.use('/api/profiles', profileRoutes);
app.use('/api/discover', discoverRoutes);
app.use('/api/nearby', nearbyRoutes);
app.use('/api/matches', matchRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/feed', feedRoutes);
app.use('/api/interests', interestRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/safety', safetyRoutes);
app.use('/vendor/mediapipe', express.static(
  path.join(__dirname, '..', 'node_modules', '@mediapipe', 'tasks-vision'),
  { etag: true, immutable: true, maxAge: '1y', index: false },
));
app.use('/vendor/libphonenumber-js', express.static(
  path.join(__dirname, '..', 'node_modules', 'libphonenumber-js', 'bundle'),
  { etag: true, immutable: true, maxAge: '1y', index: false },
));
app.get(['/admin', '/admin/'], requireAdminPage, (req, res) => {
  res.redirect(302, '/admin/index.html');
});
app.get('/admin/index.html', requireAdminPage, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(publicDirectory, 'admin', 'index.html'));
});
app.get('/admin/identity-reviews.html', requireAdminPage, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(publicDirectory, 'admin', 'identity-reviews.html'));
});
// Keep the contact inbox behind the same administrator-only page gate as identity reviews.
app.get('/admin/contact-inbox.html', requireAdminPage, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(publicDirectory, 'admin', 'contact-inbox.html'));
});
app.get('/admin/reports.html', requireAdminPage, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(publicDirectory, 'admin', 'reports.html'));
});
app.get(['/pages/edit_profile.html', '/pages/edit_profile'], requirePageAuth, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(publicDirectory, 'pages', 'edit_profile.html'));
});
['app', 'discover', 'matches', 'messages'].forEach((pageName) => {
  app.get([`/pages/${pageName}.html`, `/pages/${pageName}`], requirePageAuth, requireCompleteProfile, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDirectory, 'pages', `${pageName}.html`));
  });
});
app.use(express.static(publicDirectory, { extensions: ['html'] }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.status(404).sendFile(path.join(publicDirectory, 'pages', '404.html'));
});
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
