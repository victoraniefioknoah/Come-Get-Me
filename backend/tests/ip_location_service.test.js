const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');
const {
  IpLocationLookupError,
  isPublicIp,
  lookupIpLocation,
} = require('../services/ip_location_service');
const { ipLookupTargetForRequest } = require('../controllers/location_controller');

function providerResponse(data, ok = true) {
  return {
    ok,
    json: async () => data,
  };
}

test('uses server egress and returns only normalized location fields', async () => {
  let requestUrl = '';
  let requestOptions;
  const location = await lookupIpLocation('', async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return providerResponse({
      country_code: 'GH',
      region: 'Greater Accra',
      region_code: 'AA',
      city: 'Accra',
      postal: 'GA-123',
      country_calling_code: '+233',
      ip: '203.0.113.8',
    });
  });

  assert.equal(requestUrl, 'https://ipapi.co/json');
  assert.equal(requestOptions.cache, 'no-store');
  assert.equal(requestOptions.signal.aborted, false);
  assert.deepEqual(location, {
    country_code: 'GH',
    region: 'Greater Accra',
    region_code: 'AA',
    city: 'Accra',
    postal: 'GA-123',
    country_calling_code: '+233',
  });
});

test('looks up an explicit public visitor IP without reading forwarded headers', async () => {
  let requestUrl = '';
  const location = await lookupIpLocation('8.8.8.8', async (url) => {
    requestUrl = url;
    return providerResponse({
      country_code: 'US',
      region: 'California',
      region_code: 'CA',
      city: 'Mountain View',
      country_calling_code: '+1',
    });
  });

  assert.equal(requestUrl, 'https://ipapi.co/8.8.8.8/json');
  assert.equal(location.country_code, 'US');
});

test('normalizes IPv4-mapped visitor addresses before the provider request', async () => {
  let requestUrl = '';
  await lookupIpLocation('::ffff:8.8.8.8', async (url) => {
    requestUrl = url;
    return providerResponse({ country_code: 'US' });
  });

  assert.equal(requestUrl, 'https://ipapi.co/8.8.8.8/json');
});

test('rejects private and invalid addresses before contacting the provider', async () => {
  let requests = 0;
  const fetcher = async () => {
    requests += 1;
    return providerResponse({});
  };

  await assert.rejects(lookupIpLocation('192.168.1.42', fetcher), IpLocationLookupError);
  await assert.rejects(lookupIpLocation('not-an-ip', fetcher), IpLocationLookupError);
  assert.equal(requests, 0);
  assert.equal(isPublicIp('8.8.8.8'), true);
  assert.equal(isPublicIp('::1'), false);
  assert.equal(isPublicIp('fd00::1'), false);
  assert.equal(isPublicIp('2606:4700:4700::1111'), true);
});

test('uses the resolved Express IP only in production and ignores raw forwarded headers', () => {
  assert.equal(ipLookupTargetForRequest({
    ip: '192.168.1.42',
    headers: { 'x-forwarded-for': '8.8.8.8' },
  }, 'development'), '');
  assert.equal(ipLookupTargetForRequest({
    ip: '8.8.8.8',
    headers: { 'x-forwarded-for': '1.1.1.1' },
  }, 'production'), '8.8.8.8');
  assert.equal(ipLookupTargetForRequest({
    ip: '192.168.1.42',
    headers: { 'x-forwarded-for': '8.8.8.8' },
  }, 'production'), null);
});

test('same-origin location endpoint returns the provider result without exposing its IP', async (t) => {
  const app = require('../app');
  const previousFetch = global.fetch;
  const previousTrustProxy = app.get('trust proxy');
  const requests = [];
  let upstreamResponse = providerResponse({
    country_code: 'GH',
    region: 'Greater Accra',
    region_code: 'AA',
    city: 'Accra',
    country_calling_code: '+233',
    ip: '203.0.113.8',
  });
  global.fetch = async (url) => {
    requests.push(url);
    return upstreamResponse;
  };
  app.set('trust proxy', 0);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    global.fetch = previousFetch;
    app.set('trust proxy', previousTrustProxy);
    return new Promise((resolve) => server.close(resolve));
  });
  await new Promise((resolve) => server.once('listening', resolve));

  const { port } = server.address();
  const response = await new Promise((resolve, reject) => {
    http.get({
      host: '127.0.0.1',
      port,
      path: '/api/locations/ip',
      headers: { 'x-forwarded-for': '8.8.8.8' },
    }, (result) => {
      let body = '';
      result.setEncoding('utf8');
      result.on('data', (chunk) => { body += chunk; });
      result.on('end', () => resolve({
        status: result.statusCode,
        cacheControl: result.headers['cache-control'],
        body: JSON.parse(body),
      }));
    }).on('error', reject);
  });

  assert.equal(response.status, 200);
  assert.match(response.cacheControl, /no-store/);
  assert.deepEqual(requests, ['https://ipapi.co/json']);
  assert.deepEqual(response.body, {
    country_code: 'GH',
    region: 'Greater Accra',
    region_code: 'AA',
    city: 'Accra',
    postal: '',
    country_calling_code: '+233',
  });
  assert.equal(Object.prototype.hasOwnProperty.call(response.body, 'ip'), false);

  upstreamResponse = { ok: false, status: 429 };
  const limitedResponse = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/api/locations/ip' }, (result) => {
      let body = '';
      result.setEncoding('utf8');
      result.on('data', (chunk) => { body += chunk; });
      result.on('end', () => resolve({
        status: result.statusCode,
        body: JSON.parse(body),
      }));
    }).on('error', reject);
  });
  assert.equal(limitedResponse.status, 429);
  assert.match(limitedResponse.body.error, /temporarily limited/i);
  assert.equal(requests.length, 5);
});

test('falls back to secondary provider when ipapi.co is rate-limited', async () => {
  const seenUrls = [];
  const location = await lookupIpLocation('', async (url) => {
    seenUrls.push(url);
    if (url.includes('ipapi.co')) {
      return { ok: false, status: 429 };
    }
    return providerResponse({
      success: true,
      country_code: 'GH',
      region: 'Greater Accra',
      region_code: 'AA',
      city: 'Accra',
      postal: '',
      calling: { code: '233' },
    });
  });

  assert.equal(seenUrls.length, 2);
  assert.match(seenUrls[0], /^https:\/\/ipapi\.co/);
  assert.match(seenUrls[1], /^https:\/\/ipwho\.is/);
  assert.equal(location.country_code, 'GH');
  assert.equal(location.region, 'Greater Accra');
  assert.equal(location.city, 'Accra');
  assert.equal(location.country_calling_code, '+233');
});

test('returns a clear service error for provider failure or invalid location data', async () => {
  await assert.rejects(lookupIpLocation('', async () => providerResponse({}, false)), IpLocationLookupError);
  await assert.rejects(
    lookupIpLocation('', async () => ({ ok: false, status: 429 })),
    (error) => error instanceof IpLocationLookupError && error.statusCode === 429,
  );
  await assert.rejects(lookupIpLocation('', async () => providerResponse({ country_code: 'ZZ' })), IpLocationLookupError);
  await assert.rejects(
    lookupIpLocation('', async () => providerResponse({ error: true, reason: 'RateLimited' })),
    (error) => error instanceof IpLocationLookupError && error.statusCode === 429,
  );
});
