require('dotenv').config();
// Keep localhost-only browser IP discovery enabled for the development entry point.
process.env.NODE_ENV = 'development';
require('./server');
