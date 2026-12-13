# Local location data

`locations.sqlite` and the browser country list are generated from PlaceDB's CC0-1.0 API data. The importer downloads only country, division, and settlement records, verifies each shard against PlaceDB's SHA-256 index, and creates country/region/prefix indexes for the runtime autocomplete queries.

Stop the running Node server, then run `npm run locations:import` to refresh both generated files. Restart the server after the import. The website reads the local database only; PlaceDB is not contacted during normal location searches. Data source: <https://placedb.org> (built from Wikidata, CC0-1.0). Known coverage gaps are described at <https://github.com/mindstellar/location-data/blob/main/docs/LIMITATIONS.md>.
