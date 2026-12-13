// Imports PlaceDB's CC0 country and region shards into the indexed local location database.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const apiBase = 'https://api.placedb.org/v1';
const releaseUrl = 'https://geo.mindstellar.com/releases/latest.json';
const dataDirectory = path.join(__dirname, '..', 'data');
const databasePath = path.join(dataDirectory, 'locations.sqlite');
const countriesScriptPath = path.join(
  __dirname,
  '..',
  '..',
  'frontend',
  'assets',
  'js',
  'placedb_country_data.js',
);
const concurrency = Math.min(32, Math.max(1, Number(process.env.PLACEDB_CONCURRENCY) || 12));

function normalizeText(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .trim().toLocaleLowerCase('en');
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`PlaceDB returned HTTP ${response.status} for ${url}.`);
  return response.json();
}

async function fetchVerifiedAsset(relativePath, metadata, expectedRelease) {
  const url = `${apiBase}/${relativePath}`;
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        if (response.status < 500 && response.status !== 429) {
          throw new Error(`PlaceDB returned HTTP ${response.status} for ${relativePath}.`);
        }
        throw new Error(`PlaceDB returned HTTP ${response.status} for ${relativePath}.`);
      }
      const contents = Buffer.from(await response.arrayBuffer());
      const actualHash = createHash('sha256').update(contents).digest('hex');
      if (contents.length !== metadata.bytes || actualHash !== metadata.sha256) {
        throw new Error(`PlaceDB checksum or size did not match for ${relativePath}.`);
      }
      const data = JSON.parse(contents.toString('utf8'));
      if (data.release !== expectedRelease) {
        throw new Error(`PlaceDB release changed while importing ${relativePath}.`);
      }
      return data;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await delay(250 * (attempt + 1));
    }
  }
  throw lastError;
}

function runWorkers(items, workerCount, work, onProgress) {
  let nextItem = 0;
  let completed = 0;
  let firstError = null;
  const workers = Array.from({ length: Math.min(workerCount, items.length) }, async () => {
    while (!firstError && nextItem < items.length) {
      const item = items[nextItem];
      nextItem += 1;
      try {
        await work(item);
        completed += 1;
        if (completed % 250 === 0 || completed === items.length) onProgress(completed, items.length);
      } catch (error) {
        firstError = error;
      }
    }
  });
  return Promise.all(workers).then(() => {
    if (firstError) throw firstError;
  });
}

async function main() {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const temporaryDatabasePath = `${databasePath}.tmp-${process.pid}`;
  const temporaryCountriesPath = `${countriesScriptPath}.tmp-${process.pid}`;
  fs.rmSync(temporaryDatabasePath, { force: true });

  const [release, index] = await Promise.all([
    fetchJson(releaseUrl),
    fetchJson(`${apiBase}/index.json`),
  ]);
  const releaseVersion = index.release;
  if (!releaseVersion || release.version !== releaseVersion) {
    throw new Error('PlaceDB release metadata does not match the API index; no data was imported.');
  }
  if (!index.counts || !index.files || !Number.isInteger(index.counts.settlements)) {
    throw new Error('PlaceDB API index is missing its counts or checksums.');
  }

  const database = new Database(temporaryDatabasePath);
  let databaseClosed = false;
  let importedSettlements = 0;
  let importedRegions = 0;
  try {
    database.pragma('journal_mode = OFF');
    database.pragma('synchronous = OFF');
    database.pragma('foreign_keys = ON');
    database.exec(`
      CREATE TABLE dataset_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE countries (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL,
        calling_code TEXT NOT NULL
      );
      CREATE TABLE regions (
        country_code TEXT NOT NULL,
        id INTEGER NOT NULL,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL,
        iso_code TEXT NOT NULL,
        unassigned INTEGER NOT NULL,
        PRIMARY KEY (country_code, id),
        FOREIGN KEY (country_code) REFERENCES countries(code)
      );
      -- Source IDs are retained as data, not keys; PlaceDB may repeat a place across division shards.
      CREATE TABLE settlements (
        source_id INTEGER NOT NULL,
        country_code TEXT NOT NULL,
        region_id INTEGER,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL,
        FOREIGN KEY (country_code, region_id) REFERENCES regions(country_code, id)
      );
    `);

    const countriesData = await fetchVerifiedAsset(
      'countries.json',
      index.files['countries.json'],
      releaseVersion,
    );
    const rawCountries = countriesData.countries
      .filter((country) => /^[A-Z]{2}$/.test(country.code) && country.name);
    const rawDialCodes = rawCountries.map((country) => (
      Array.isArray(country.calling_code)
        ? country.calling_code
          .filter((value) => /^\+[1-9]\d{0,5}$/.test(value))
          .map((value) => value.slice(1))
        : []
    ));
    const baseDialCodes = new Set(rawDialCodes.flat().filter((value) => value.length <= 3));
    const countries = rawCountries.map((country, index) => {
      const dialCodes = rawDialCodes[index];
      const sharedDialCode = [...baseDialCodes]
        .filter((code) => dialCodes.length && dialCodes.every((value) => value.startsWith(code)))
        .sort((first, second) => second.length - first.length)[0];
      const directDialCode = dialCodes.find((value) => value.length <= 3);
      return {
        code: country.code,
        name: country.name,
        nameKey: normalizeText(country.name),
        callingCode: sharedDialCode
          ? `+${sharedDialCode}`
          : directDialCode
            ? `+${directDialCode}`
            : '',
      };
    });
    if (countries.length !== index.counts.countries) {
      throw new Error(`Expected ${index.counts.countries} countries; PlaceDB supplied ${countries.length}.`);
    }

    const insertCountry = database.prepare(
      'INSERT INTO countries (code, name, name_key, calling_code) VALUES (?, ?, ?, ?)',
    );
    const insertRegion = database.prepare(
      `INSERT INTO regions (country_code, id, name, name_key, iso_code, unassigned)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertSettlement = database.prepare(
      `INSERT INTO settlements (source_id, country_code, region_id, name, name_key)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const saveMetadata = database.prepare('INSERT INTO dataset_meta (key, value) VALUES (?, ?)');

    database.transaction(() => {
      countries.forEach((country) => {
        insertCountry.run(country.code, country.name, country.nameKey, country.callingCode);
      });
    })();

    const regionFiles = countries.map(({ code }) => `regions/${code}.json`);
    const regionDataByCountry = new Map();
    await runWorkers(regionFiles, concurrency, async (relativePath) => {
      const data = await fetchVerifiedAsset(relativePath, index.files[relativePath], releaseVersion);
      const countryCode = relativePath.split('/')[1].replace('.json', '');
      if (data.country !== countryCode || !Array.isArray(data.regions)) {
        throw new Error(`PlaceDB returned malformed region data for ${countryCode}.`);
      }
      const regions = data.regions.map((region) => ({
        id: region.id,
        name: region.name,
        nameKey: normalizeText(region.name),
        isoCode: typeof region.iso_3166_2 === 'string' ? region.iso_3166_2 : '',
        unassigned: Boolean(region.unassigned),
        settlements: Number(region.settlements) || 0,
      }));
      const insertRegions = database.transaction(() => {
        regions.forEach((region) => {
          insertRegion.run(
            countryCode,
            region.id,
            region.name,
            region.nameKey,
            region.isoCode,
            Number(region.unassigned),
          );
        });
      });
      insertRegions();
      importedRegions += regions.length;
      regionDataByCountry.set(countryCode, regions);
    }, (completed, total) => {
      console.log(`Imported PlaceDB divisions: ${completed}/${total}`);
    });

    const cityFiles = [];
    regionDataByCountry.forEach((regions, countryCode) => {
      regions.forEach((region) => {
        if (region.settlements === 0) return;
        const relativePath = `cities/${countryCode}/${region.id}.json`;
        if (!index.files[relativePath]) {
          throw new Error(`PlaceDB is missing the settlement shard ${relativePath}.`);
        }
        cityFiles.push({ countryCode, region, relativePath });
      });
    });

    // PlaceDB shards settlements by country and division, so imports and runtime reads stay bounded.
    await runWorkers(cityFiles, concurrency, async ({ countryCode, region, relativePath }) => {
      const data = await fetchVerifiedAsset(relativePath, index.files[relativePath], releaseVersion);
      if (data.country !== countryCode || data.region !== region.id || !Array.isArray(data.settlements)) {
        throw new Error(`PlaceDB returned malformed settlement data for ${relativePath}.`);
      }
      if (data.settlements.length !== region.settlements) {
        throw new Error(`PlaceDB settlement count did not match for ${relativePath}.`);
      }
      const insertSettlements = database.transaction(() => {
        data.settlements.forEach((settlement) => {
          if (!Number.isInteger(settlement.id) || typeof settlement.name !== 'string' || !settlement.name.trim()) {
            throw new Error(`PlaceDB returned an invalid settlement in ${relativePath}.`);
          }
          insertSettlement.run(
            settlement.id,
            countryCode,
            region.unassigned ? null : region.id,
            settlement.name.trim(),
            normalizeText(settlement.name),
          );
        });
      });
      insertSettlements();
      importedSettlements += data.settlements.length;
    }, (completed, total) => {
      console.log(`Imported PlaceDB settlement shards: ${completed}/${total}`);
    });

    if (importedRegions !== index.counts.regions) {
      throw new Error(`Expected ${index.counts.regions} divisions; imported ${importedRegions}.`);
    }
    if (importedSettlements !== index.counts.settlements) {
      throw new Error(`Expected ${index.counts.settlements} settlements; imported ${importedSettlements}.`);
    }

    database.exec(`
      CREATE INDEX countries_name_key ON countries(name_key);
      CREATE INDEX regions_by_country_name ON regions(country_code, unassigned, name_key);
      CREATE INDEX regions_by_country_code ON regions(country_code, iso_code);
      CREATE INDEX settlements_by_country_prefix ON settlements(country_code, name_key);
      CREATE INDEX settlements_by_region_prefix ON settlements(country_code, region_id, name_key);
    `);
    database.transaction(() => {
      [
        ['source', 'PlaceDB / Wikidata'],
        ['license', 'CC0-1.0'],
        ['release', releaseVersion],
        ['countries', String(countries.length)],
        ['regions', String(importedRegions)],
        ['settlements', String(importedSettlements)],
      ].forEach(([key, value]) => saveMetadata.run(key, value));
    })();
    database.pragma('optimize');
    database.close();
    databaseClosed = true;

    const countriesScript = `// Generated from the local PlaceDB CC0 country records by the location import script.\nwindow.CGM_PLACEDB_COUNTRIES = ${JSON.stringify(countries.map(({ code, name }) => ({ code, name })))};\n`;
    fs.writeFileSync(temporaryCountriesPath, countriesScript);
    fs.rmSync(databasePath, { force: true });
    fs.renameSync(temporaryDatabasePath, databasePath);
    fs.renameSync(temporaryCountriesPath, countriesScriptPath);

    console.log(JSON.stringify({
      release: releaseVersion,
      countries: countries.length,
      regions: importedRegions,
      settlements: importedSettlements,
      databaseBytes: fs.statSync(databasePath).size,
    }, null, 2));
  } catch (error) {
    if (!databaseClosed) database.close();
    fs.rmSync(temporaryDatabasePath, { force: true });
    fs.rmSync(temporaryCountriesPath, { force: true });
    throw error;
  }
}

main().catch((error) => {
  console.error(`PlaceDB import failed: ${error.message}`);
  process.exitCode = 1;
});
