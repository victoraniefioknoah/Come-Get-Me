// Builds the local GeoNames coordinate database from the official tab-separated downloads.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const Database = require('better-sqlite3');

const dataDirectory = path.join(__dirname, '..', 'data');
const databasePath = path.join(dataDirectory, 'geonames.sqlite');
const temporaryDatabasePath = `${databasePath}.tmp-${process.pid}`;

function normalizeText(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .trim().toLocaleLowerCase('en');
}

function normalizeRegionName(value) {
  return normalizeText(value).replace(/\s+(?:state|province|territory|region)$/i, '');
}

function validCoordinates(latitudeValue, longitudeValue) {
  if ([latitudeValue, longitudeValue].some((value) => (
    value === null || value === undefined
    || (typeof value !== 'number' && typeof value !== 'string')
    || (typeof value === 'string' && !value.trim())
  ))) return null;
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

function coordinateE4(value) {
  return Math.round(value * 10000);
}

async function forEachLine(filePath, visit) {
  const lines = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (line) visit(line.split('\t'));
  }
}

async function importPlaces(filePath, database) {
  const insert = database.prepare(`
    INSERT INTO places (
      geoname_id, name_key, ascii_name_key, country_code, admin1_code,
      latitude_e4, longitude_e4, population
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMany = database.transaction((records) => {
    for (const record of records) insert.run(...record);
  });
  let records = [];
  let imported = 0;
  await forEachLine(filePath, (fields) => {
    if (fields[6] !== 'P' || !/^[A-Z]{2}$/.test(fields[8] || '')) return;
    const coordinates = validCoordinates(fields[4], fields[5]);
    if (!coordinates || !fields[1]) return;
    records.push([
      Number(fields[0]),
      normalizeText(fields[1]),
      normalizeText(fields[2]),
      fields[8],
      fields[10] || '',
      coordinateE4(coordinates.latitude),
      coordinateE4(coordinates.longitude),
      Number(fields[14]) || 0,
    ]);
    if (records.length === 1000) {
      insertMany(records);
      imported += records.length;
      records = [];
    }
  });
  if (records.length) {
    insertMany(records);
    imported += records.length;
  }
  return imported;
}

async function importRegionNames(filePath, database) {
  const insert = database.prepare(`
    INSERT OR REPLACE INTO admin1_regions (
      country_code, region_code, name_key, ascii_name_key
    ) VALUES (?, ?, ?, ?)
  `);
  const insertMany = database.transaction((records) => {
    for (const record of records) insert.run(...record);
  });
  let records = [];
  let imported = 0;
  await forEachLine(filePath, (fields) => {
    const [countryCode, regionCode] = String(fields[0] || '').split('.');
    if (!/^[A-Z]{2}$/.test(countryCode || '') || !regionCode || !fields[1]) return;
    records.push([
      countryCode,
      regionCode,
      normalizeRegionName(fields[1]),
      normalizeRegionName(fields[2]),
    ]);
    if (records.length === 1000) {
      insertMany(records);
      imported += records.length;
      records = [];
    }
  });
  if (records.length) {
    insertMany(records);
    imported += records.length;
  }
  return imported;
}

async function importRegionCoordinates(filePath, database) {
  const insert = database.prepare(`
    INSERT INTO admin1_regions (
      country_code, region_code, name_key, ascii_name_key, latitude_e4, longitude_e4
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (country_code, region_code) DO UPDATE SET
      latitude_e4 = excluded.latitude_e4, longitude_e4 = excluded.longitude_e4
  `);
  const insertMany = database.transaction((records) => {
    for (const record of records) insert.run(...record);
  });
  let records = [];
  let imported = 0;
  await forEachLine(filePath, (fields) => {
    if (fields[6] !== 'A' || !/^ADM1H?$/.test(fields[7] || '')
      || !/^[A-Z]{2}$/.test(fields[8] || '') || !fields[10] || !fields[1]) return;
    const coordinates = validCoordinates(fields[4], fields[5]);
    if (!coordinates) return;
    records.push([
      fields[8],
      fields[10],
      normalizeRegionName(fields[1]),
      normalizeRegionName(fields[2]),
      coordinateE4(coordinates.latitude),
      coordinateE4(coordinates.longitude),
    ]);
    if (records.length === 500) {
      insertMany(records);
      imported += records.length;
      records = [];
    }
  });
  if (records.length) {
    insertMany(records);
    imported += records.length;
  }
  return imported;
}

async function importPostalCodes(filePath, database) {
  const insert = database.prepare(`
    INSERT INTO postal_codes (
      country_code, postal_code_key, place_name_key, admin1_code,
      latitude_e4, longitude_e4, accuracy
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMany = database.transaction((records) => {
    for (const record of records) insert.run(...record);
  });
  let records = [];
  let imported = 0;
  await forEachLine(filePath, (fields) => {
    if (!/^[A-Z]{2}$/.test(fields[0] || '') || !fields[1]) return;
    const coordinates = validCoordinates(fields[9], fields[10]);
    if (!coordinates) return;
    records.push([
      fields[0],
      fields[1].toUpperCase().replace(/[^A-Z0-9]/g, ''),
      normalizeText(fields[2]),
      fields[4] || '',
      coordinateE4(coordinates.latitude),
      coordinateE4(coordinates.longitude),
      Number(fields[11]) || 0,
    ]);
    if (records.length === 1000) {
      insertMany(records);
      imported += records.length;
      records = [];
    }
  });
  if (records.length) {
    insertMany(records);
    imported += records.length;
  }
  return imported;
}

async function main() {
  const inputPaths = process.argv.slice(2);
  if (inputPaths.length !== 4
    || !inputPaths.every((filePath) => fs.existsSync(path.resolve(filePath)))) {
    throw new Error(
      'Pass extracted cities500.txt, postalCodes/allCountries.txt, dump/allCountries.txt, and admin1CodesASCII.txt paths.',
    );
  }
  const [placesPath, postalCodesPath, allCountriesPath, regionNamesPath] = inputPaths.map(
    (filePath) => path.resolve(filePath),
  );
  fs.mkdirSync(dataDirectory, { recursive: true });
  fs.rmSync(temporaryDatabasePath, { force: true });
  const database = new Database(temporaryDatabasePath);
  let databaseClosed = false;
  try {
    database.pragma('journal_mode = OFF');
    database.pragma('synchronous = OFF');
    database.exec(`
      CREATE TABLE places (
        geoname_id INTEGER PRIMARY KEY,
        name_key TEXT NOT NULL,
        ascii_name_key TEXT NOT NULL,
        country_code TEXT NOT NULL,
        admin1_code TEXT NOT NULL,
        latitude_e4 INTEGER NOT NULL,
        longitude_e4 INTEGER NOT NULL,
        population INTEGER NOT NULL
      );
      CREATE TABLE admin1_regions (
        country_code TEXT NOT NULL,
        region_code TEXT NOT NULL,
        name_key TEXT NOT NULL,
        ascii_name_key TEXT NOT NULL,
        latitude_e4 INTEGER,
        longitude_e4 INTEGER,
        PRIMARY KEY (country_code, region_code)
      );
      CREATE TABLE postal_codes (
        country_code TEXT NOT NULL,
        postal_code_key TEXT NOT NULL,
        place_name_key TEXT NOT NULL,
        admin1_code TEXT NOT NULL,
        latitude_e4 INTEGER NOT NULL,
        longitude_e4 INTEGER NOT NULL,
        accuracy INTEGER NOT NULL
      );
    `);

    const placeCount = await importPlaces(placesPath, database);
    const regionNameCount = await importRegionNames(regionNamesPath, database);
    const regionCount = await importRegionCoordinates(allCountriesPath, database);
    const postalCount = await importPostalCodes(postalCodesPath, database);
    database.exec(`
      CREATE INDEX places_country_name ON places (country_code, name_key);
      CREATE INDEX places_country_ascii_name
        ON places (country_code, ascii_name_key);
      CREATE INDEX postal_country_code
        ON postal_codes (country_code, postal_code_key, accuracy DESC);
      CREATE INDEX admin1_country_name
        ON admin1_regions (country_code, name_key, ascii_name_key);
    `);
    database.close();
    databaseClosed = true;
    fs.rmSync(databasePath, { force: true });
    fs.renameSync(temporaryDatabasePath, databasePath);
    console.log(`Imported ${placeCount} populated places, ${regionNameCount} region names, ${regionCount} region centres, and ${postalCount} postal locations.`);
  } catch (error) {
    if (!databaseClosed) database.close();
    fs.rmSync(temporaryDatabasePath, { force: true });
    throw error;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
