const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const databasePath = path.resolve(
  process.argv[2] || path.join(__dirname, '..', 'data', 'geonames.sqlite'),
);
const batchSize = 1000;

function columnsFor(database, table) {
  return new Set(database.pragma(`table_info(${table})`).map((column) => column.name));
}

function coordinateExpression(columns, name) {
  if (columns.has(`${name}_e4`)) return `${name}_e4`;
  return `CAST(round(${name} * 10000.0) AS INTEGER)`;
}

function nullableCoordinateExpression(columns, name) {
  if (columns.has(`${name}_e4`)) return `${name}_e4`;
  return `CASE WHEN ${name} IS NULL THEN NULL ELSE ${coordinateExpression(columns, name)} END`;
}

function countTables(database) {
  return Object.fromEntries(['places', 'postal_codes', 'admin1_regions'].map((table) => [
    table,
    database.prepare(`SELECT count(*) AS count FROM ${table}`).get().count,
  ]));
}

function countCountryCoverage(database) {
  return Object.fromEntries(['places', 'postal_codes', 'admin1_regions'].map((table) => [
    table,
    database.prepare(`SELECT count(DISTINCT country_code) AS count FROM ${table}`).get().count,
  ]));
}

function copyRows(source, target, selectSql, insertSql, mapRow) {
  const insert = target.prepare(insertSql);
  const insertBatch = target.transaction((records) => {
    for (const record of records) insert.run(...record);
  });
  let batch = [];
  let count = 0;
  for (const row of source.prepare(selectSql).iterate()) {
    batch.push(mapRow(row));
    if (batch.length === batchSize) {
      insertBatch(batch);
      count += batch.length;
      batch = [];
    }
  }
  if (batch.length) {
    insertBatch(batch);
    count += batch.length;
  }
  return count;
}

function createCompactDatabase(source, targetPath) {
  const target = new Database(targetPath);
  try {
    target.pragma('page_size = 4096');
    target.pragma('journal_mode = OFF');
    target.pragma('synchronous = OFF');
    target.pragma('temp_store = FILE');
    target.exec(`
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

    const placesColumns = columnsFor(source, 'places');
    const regionColumns = columnsFor(source, 'admin1_regions');
    const postalColumns = columnsFor(source, 'postal_codes');
    const counts = {
      places: copyRows(
        source,
        target,
        `SELECT geoname_id, name_key, ascii_name_key, country_code, admin1_code,
          ${coordinateExpression(placesColumns, 'latitude')} AS latitude_e4,
          ${coordinateExpression(placesColumns, 'longitude')} AS longitude_e4,
          population FROM places`,
        `INSERT INTO places (
          geoname_id, name_key, ascii_name_key, country_code, admin1_code,
          latitude_e4, longitude_e4, population
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        (row) => [
          row.geoname_id,
          row.name_key,
          row.ascii_name_key,
          row.country_code,
          row.admin1_code,
          row.latitude_e4,
          row.longitude_e4,
          row.population,
        ],
      ),
      admin1_regions: copyRows(
        source,
        target,
        `SELECT country_code, region_code, name_key, ascii_name_key,
          ${nullableCoordinateExpression(regionColumns, 'latitude')} AS latitude_e4,
          ${nullableCoordinateExpression(regionColumns, 'longitude')} AS longitude_e4
          FROM admin1_regions`,
        `INSERT INTO admin1_regions (
          country_code, region_code, name_key, ascii_name_key, latitude_e4, longitude_e4
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        (row) => [
          row.country_code,
          row.region_code,
          row.name_key,
          row.ascii_name_key,
          row.latitude_e4,
          row.longitude_e4,
        ],
      ),
      postal_codes: copyRows(
        source,
        target,
        `SELECT country_code, postal_code_key, place_name_key, admin1_code,
          ${coordinateExpression(postalColumns, 'latitude')} AS latitude_e4,
          ${coordinateExpression(postalColumns, 'longitude')} AS longitude_e4,
          accuracy FROM postal_codes`,
        `INSERT INTO postal_codes (
          country_code, postal_code_key, place_name_key, admin1_code,
          latitude_e4, longitude_e4, accuracy
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        (row) => [
          row.country_code,
          row.postal_code_key,
          row.place_name_key,
          row.admin1_code,
          row.latitude_e4,
          row.longitude_e4,
          row.accuracy,
        ],
      ),
    };

    target.exec(`
      CREATE INDEX places_country_name ON places (country_code, name_key);
      CREATE INDEX places_country_ascii_name ON places (country_code, ascii_name_key);
      CREATE INDEX postal_country_code
        ON postal_codes (country_code, postal_code_key, accuracy DESC);
      CREATE INDEX admin1_country_name
        ON admin1_regions (country_code, name_key, ascii_name_key);
    `);
    target.pragma('journal_mode = DELETE');
    target.pragma('synchronous = FULL');
    target.exec('VACUUM');
    return counts;
  } finally {
    target.close();
  }
}

function validateCompactDatabase(filePath, expectedCounts, expectedCoverage) {
  const database = new Database(filePath, { readonly: true, fileMustExist: true });
  try {
    const integrity = database.pragma('quick_check');
    if (integrity.length !== 1 || integrity[0].quick_check !== 'ok') {
      throw new Error(`GeoNames database integrity check failed: ${JSON.stringify(integrity)}`);
    }
    if (JSON.stringify(countTables(database)) !== JSON.stringify(expectedCounts)) {
      throw new Error('GeoNames compaction changed the number of records.');
    }
    if (JSON.stringify(countCountryCoverage(database)) !== JSON.stringify(expectedCoverage)) {
      throw new Error('GeoNames compaction changed country coverage.');
    }

    const cityPlan = database.prepare(`
      EXPLAIN QUERY PLAN
      SELECT geoname_id FROM places WHERE country_code = ? AND name_key = ?
    `).all('US', 'new york city').map((row) => row.detail);
    const postalPlan = database.prepare(`
      EXPLAIN QUERY PLAN
      SELECT postal_code_key FROM postal_codes
      WHERE country_code = ? AND postal_code_key = ?
    `).all('US', '10001').map((row) => row.detail);
    if (!cityPlan.some((detail) => detail.includes('places_country_name'))
      || !postalPlan.some((detail) => detail.includes('postal_country_code'))) {
      throw new Error('GeoNames lookup indexes are missing from the compact database.');
    }
    return integrity[0].quick_check;
  } finally {
    database.close();
  }
}

function main() {
  if (!fs.existsSync(databasePath)) {
    throw new Error(`GeoNames database is missing: ${databasePath}`);
  }

  const temporaryDirectory = fs.mkdtempSync(
    path.join(path.dirname(databasePath), `.geonames-prepare-${process.pid}-`),
  );
  const compactPath = path.join(temporaryDirectory, 'geonames.sqlite');
  const backupPath = path.join(temporaryDirectory, 'original.sqlite');
  let source;
  try {
    source = new Database(databasePath, { readonly: true, fileMustExist: true });
    const sourceIntegrity = source.pragma('quick_check');
    if (sourceIntegrity.length !== 1 || sourceIntegrity[0].quick_check !== 'ok') {
      throw new Error(`Source GeoNames database integrity check failed: ${JSON.stringify(sourceIntegrity)}`);
    }
    const sourceCounts = countTables(source);
    const sourceCoverage = countCountryCoverage(source);
    const compactCounts = createCompactDatabase(source, compactPath);
    source.close();
    source = null;
    if (Object.keys(sourceCounts).some((table) => sourceCounts[table] !== compactCounts[table])) {
      throw new Error('GeoNames compaction did not copy every source record.');
    }
    const integrity = validateCompactDatabase(compactPath, sourceCounts, sourceCoverage);

    fs.renameSync(databasePath, backupPath);
    try {
      fs.renameSync(compactPath, databasePath);
    } catch (error) {
      fs.renameSync(backupPath, databasePath);
      throw error;
    }
    fs.unlinkSync(backupPath);

    console.log(JSON.stringify({
      databaseBytes: fs.statSync(databasePath).size,
      records: compactCounts,
      countries: sourceCoverage,
      integrity,
      memoryBytes: process.memoryUsage(),
      peakRssPlatformUnits: process.resourceUsage().maxRSS,
    }));
  } finally {
    if (source) source.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
