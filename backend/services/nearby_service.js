// Validates GeoJSON points and calculates rounded distances for Nearby results.
function readCoordinates(latitude, longitude) {
  if (!['number', 'string'].includes(typeof latitude)
    || !['number', 'string'].includes(typeof longitude)
    || latitude === ''
    || longitude === null || longitude === undefined || longitude === ''
    || (typeof latitude === 'string' && !latitude.trim())
    || (typeof longitude === 'string' && !longitude.trim())) return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90
    || !Number.isFinite(lng) || lng < -180 || lng > 180) return null;
  return { latitude: lat, longitude: lng };
}

function readGeoJsonCoordinates(point) {
  if (!point || point.type !== 'Point' || !Array.isArray(point.coordinates)
    || point.coordinates.length !== 2) return null;
  return readCoordinates(point.coordinates[1], point.coordinates[0]);
}

function distanceBetween(first, second, earthRadius) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDifference = radians(second.latitude - first.latitude);
  const longitudeDifference = radians(second.longitude - first.longitude);
  const firstLatitude = radians(first.latitude);
  const secondLatitude = radians(second.latitude);
  const haversine = Math.min(1, Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(firstLatitude) * Math.cos(secondLatitude)
      * Math.sin(longitudeDifference / 2) ** 2);
  return earthRadius * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function distanceMiles(first, second) {
  return Math.round(distanceBetween(first, second, 3958.8));
}

function distanceKilometres(first, second) {
  return Math.round(distanceBetween(first, second, 6371.0088));
}

module.exports = {
  distanceKilometres,
  distanceMiles,
  readCoordinates,
  readGeoJsonCoordinates,
};
