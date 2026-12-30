/**
 * Geocode a mailing address and match it to a 2026 Bastrop County precinct.
 * Uses the same TLC Precincts26P polygons and chair list as /about/precincts-map/.
 */
import precinctsGeojson from "../src/data/precincts-geojson.json" with { type: "json" };
import contacts from "../src/data/contacts.json" with { type: "json" };

const CENSUS_URL = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const LOOKUP_TIMEOUT_MS = 12_000;

/**
 * @param {string} precinct
 */
export function chairForPrecinct(precinct) {
  const person = contacts.find((entry) => entry.precinct === precinct);
  if (!person) return { name: "Vacant", vacant: true };
  return { name: person.name, vacant: false };
}

/**
 * @param {{ street: string, addr2?: string, city: string, state: string, zip: string }} address
 * @returns {Promise<{ precinct: string | null, chair: string | null, vacant: boolean, geocoded: boolean }>}
 */
export async function lookupPrecinct(address) {
  const line = formatAddress(address);
  const point = (await geocodeCensus(line)) || (await geocodeNominatim(line));
  if (!point) {
    return { precinct: null, chair: null, vacant: false, geocoded: false };
  }
  const precinct = findPrecinctForCoordinate(point.lon, point.lat);
  if (!precinct) {
    return { precinct: null, chair: null, vacant: false, geocoded: true };
  }
  const chair = chairForPrecinct(precinct);
  return { precinct, chair: chair.name, vacant: chair.vacant, geocoded: true };
}

/**
 * @param {{ street: string, addr2?: string, city: string, state: string, zip: string }} address
 */
export function formatAddress(address) {
  const street = [address.street, address.addr2].filter(Boolean).join(" ");
  return `${street}, ${address.city}, ${address.state} ${address.zip}`;
}

/**
 * @param {string} line
 * @returns {Promise<{ lon: number, lat: number } | null>}
 */
async function geocodeCensus(line) {
  const url = `${CENSUS_URL}?benchmark=Public_AR_Current&format=json&address=${encodeURIComponent(line)}`;
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const match = data?.result?.addressMatches?.[0];
    const lon = Number(match?.coordinates?.x);
    const lat = Number(match?.coordinates?.y);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    return { lon, lat };
  } catch (error) {
    console.error(JSON.stringify({ message: "census geocode failed", reason: error instanceof Error ? error.name : "error" }));
    return null;
  }
}

/**
 * Same fallback the precincts map uses when a geocoder is needed.
 * @param {string} line
 * @returns {Promise<{ lon: number, lat: number } | null>}
 */
async function geocodeNominatim(line) {
  const url = `${NOMINATIM_URL}?format=json&limit=1&q=${encodeURIComponent(line)}`;
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "Accept-Language": "en",
        "User-Agent": "BastropCountyGOP/1.0 (https://bastropctygop.com; newsletter signup)",
      },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const results = await response.json();
    const match = Array.isArray(results) ? results[0] : null;
    const lon = Number(match?.lon);
    const lat = Number(match?.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    return { lon, lat };
  } catch (error) {
    console.error(JSON.stringify({ message: "nominatim geocode failed", reason: error instanceof Error ? error.name : "error" }));
    return null;
  }
}

/**
 * Ray-casting check used by the precincts map.
 * @param {number} lon
 * @param {number} lat
 */
export function findPrecinctForCoordinate(lon, lat) {
  const point = [lon, lat];
  for (const feature of precinctsGeojson.features) {
    const geom = feature.geometry;
    if (geom.type === "Polygon") {
      if (isPointInPolygon(point, geom.coordinates[0])) {
        return String(feature.properties.precinct);
      }
    } else if (geom.type === "MultiPolygon") {
      for (const polygon of geom.coordinates) {
        if (isPointInPolygon(point, polygon[0])) {
          return String(feature.properties.precinct);
        }
      }
    }
  }
  return null;
}

/**
 * @param {number[]} point
 * @param {number[][]} ring
 */
function isPointInPolygon(point, ring) {
  const x = point[0];
  const y = point[1];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
