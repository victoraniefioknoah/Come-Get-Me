# Local location data

`locations.sqlite` and the browser country list are generated from PlaceDB's CC0-1.0 API data. The importer downloads only country, division, and settlement records, verifies each shard against PlaceDB's SHA-256 index, and creates country/region/prefix indexes for the runtime autocomplete queries.

Stop the running Node server, then run `npm run locations:import` to refresh both generated files. Restart the server after the import. The website reads the local database only; PlaceDB is not contacted during normal location searches. Data source: <https://placedb.org> (built from Wikidata, CC0-1.0). Known coverage gaps are described at <https://github.com/mindstellar/location-data/blob/main/docs/LIMITATIONS.md>.

`geonames.sqlite` contains the locally imported coordinates used by Nearby. It is built from GeoNames `cities500.zip`, the postal-code `allCountries.zip`, the geographic-dump `allCountries.zip`, and `admin1CodesASCII.txt`. GeoNames data is licensed under CC BY 4.0; attribution: <https://www.geonames.org/>. Download and extract those files from <https://download.geonames.org/export/dump/> and <https://download.geonames.org/export/zip/>. Stop the Node server before rebuilding this database, then run:

```text
npm run geonames:import -- <cities500.txt> <postalCodes/allCountries.txt> <dump/allCountries.txt> <admin1CodesASCII.txt>
```

The importer retains populated places, postal locations, and first-level administrative-region coordinates for every country present in the source files, with indexes for country, city-name, region, and postal-code lookups. Normal application requests use prepared, indexed queries against the local SQLite database; the database is opened read-only and is never downloaded or used to store member information during a request. Saved coordinates identify a postal-code, city, or regional centre, not a member's exact residence.

`npm run geonames:prepare` compacts the database without removing rows or country coverage, verifies row and country counts, checks SQLite integrity, and creates the runtime indexes. The current source has 237,833 populated places across 246 country codes, 1,836,428 postal records across 125 country codes, and 4,178 administrative regions across 228 country codes. A full-coverage prepared copy measured 138,268,672 bytes (about 138.3 MB); this is above the 100 MB goal, so global coverage has been retained rather than dropping records. The current source file is 262,606,848 bytes. Because preparation runs after download, Git LFS storage and download bandwidth must account for the full source file, not just the smaller prepared copy.

Stop the running Node server before running `npm run geonames:prepare` locally. The application opens the resulting database read-only. Render should download the source database through Git LFS, run the preparation command, and then start the application. The database is part of the application bundle and does not require a persistent disk.
