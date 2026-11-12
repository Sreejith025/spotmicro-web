/**
 * SpotMicro Position Provider & Geographic Projection Abstraction
 * 
 * Provides a clean abstraction between Geographic Coordinates (Latitude/Longitude)
 * and Robot Local Simulation Coordinates (X/Y in meters relative to origin).
 * 
 * COORDINATE CONVENTION:
 * +X = East (meters)
 * -X = West (meters)
 * +Y = North (meters)
 * -Y = South (meters)
 * 
 * Increasing Latitude  -> +Y
 * Increasing Longitude -> +X
 * 
 * HEADING CONVENTION:
 * 0°   = North
 * 90°  = East
 * 180° = South
 * 270° = West
 * 
 * SOFTWARE-ONLY SIMULATION STAGE:
 * - Current provider: SimulatedPositionProvider (source = "simulation")
 * - Future provider:  NEO6MPositionProvider (source = "neo6m", physical GPS)
 * - Physical GPS (NEO-6M) is NOT connected or active.
 */

export interface GeoCoordinate {
  latitude: number;
  longitude: number;
  // Aliases for component convenience
  lat?: number;
  lon?: number;
}

export interface SimCoordinate {
  x: number;
  y: number;
}

export interface PositionReading {
  latitude: number;
  longitude: number;
  heading: number; // 0..360 compass degrees (0 = North, 90 = East, 180 = South, 270 = West)
  timestamp: number;
  source: 'simulation' | 'neo6m';
}

export interface PositionProvider {
  /** Returns the current position reading including lat, lon, heading, timestamp, and source. */
  getCurrentPosition(simPos?: SimCoordinate, simHeading?: number): PositionReading;
  /** Converts simulation metric offsets (x = East, y = North) to geographic Lat/Lon. */
  simToGeo(x: number, y: number): GeoCoordinate;
  /** Converts geographic Lat/Lon to local simulation metric offsets (x = East, y = North). */
  geoToSim(lat: number, lon: number): SimCoordinate;
  /** Returns the simulation origin reference coordinate. */
  getOrigin(): GeoCoordinate;
  /** Sets a new reference origin coordinate. */
  setOrigin(origin: GeoCoordinate): void;
  /** Returns whether real physical GPS hardware is connected (false for simulation). */
  isHardwareActive(): boolean;
  /** Returns the provider name for diagnostic display. */
  getProviderName(): string;
}

// Configurable Simulation Origin (Default: 12.971587, 77.594784)
const envLat = import.meta.env.VITE_SIMULATION_ORIGIN_LAT;
const envLon = import.meta.env.VITE_SIMULATION_ORIGIN_LON;

// Maximum allowed destination distance from simulation origin (1.5 km circular operating boundary)
export const MAX_DESTINATION_DISTANCE_METERS = 1500.0;

export const SIMULATION_ORIGIN: GeoCoordinate = {
  latitude: envLat ? parseFloat(envLat) : 12.971587,
  longitude: envLon ? parseFloat(envLon) : 77.594784,
  lat: envLat ? parseFloat(envLat) : 12.971587,
  lon: envLon ? parseFloat(envLon) : 77.594784,
};

// Tangent-plane approximation constants
export const METERS_PER_DEGREE_LAT = 111320.0;

export function getMetersPerDegreeLon(originLat: number): number {
  const rad = (originLat * Math.PI) / 180.0;
  return METERS_PER_DEGREE_LAT * Math.cos(rad);
}

/**
 * Converts geographic Latitude and Longitude to simulation Cartesian space:
 * x_meters = (longitude - origin_longitude) * meters_per_degree_lon
 * y_meters = (latitude - origin_latitude) * meters_per_degree_lat
 */
export function geoToSimMeters(
  lat: number,
  lon: number,
  origin: GeoCoordinate = SIMULATION_ORIGIN
): SimCoordinate {
  const mLon = getMetersPerDegreeLon(origin.latitude);
  const x = (lon - origin.longitude) * mLon;
  const y = (lat - origin.latitude) * METERS_PER_DEGREE_LAT;
  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
  };
}

/**
 * Converts local simulation Cartesian space to geographic Latitude and Longitude:
 * latitude = origin_latitude + (y_meters / meters_per_degree_lat)
 * longitude = origin_longitude + (x_meters / meters_per_degree_lon)
 */
export function simMetersToGeo(
  x: number,
  y: number,
  origin: GeoCoordinate = SIMULATION_ORIGIN
): GeoCoordinate {
  const mLon = getMetersPerDegreeLon(origin.latitude);
  const lat = origin.latitude + (y / METERS_PER_DEGREE_LAT);
  const lon = origin.longitude + (x / mLon);
  const roundLat = Number(lat.toFixed(7));
  const roundLon = Number(lon.toFixed(7));
  return {
    latitude: roundLat,
    longitude: roundLon,
    lat: roundLat,
    lon: roundLon,
  };
}

/**
 * Converts simulation internal heading (0 = +X/East, 90 = +Y/North)
 * to compass heading (0 = North, 90 = East, 180 = South, 270 = West).
 */
export function simHeadingToCompass(simHeading: number): number {
  const norm = ((simHeading % 360) + 360) % 360;
  return (450 - norm) % 360;
}

/**
 * Converts compass heading (0 = North, 90 = East, 180 = South, 270 = West)
 * to simulation internal heading (0 = +X/East, 90 = +Y/North).
 */
export function compassToSimHeading(compassHeading: number): number {
  const norm = ((compassHeading % 360) + 360) % 360;
  return (450 - norm) % 360;
}

/**
 * Calculates Euclidean distance in local metric simulation space:
 * distance = sqrt(dx² + dy²)
 */
export function computeMetricDistance(
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.hypot(dx, dy);
}

/**
 * Formats distance in meters or kilometers (Section 10):
 * - < 1000m: "850 m" or "18.6 m"
 * - >= 1000m: "1.24 km", "1.50 km"
 */
export function formatDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  if (meters >= 100 && Math.abs(meters - Math.round(meters)) < 0.05) {
    return `${Math.round(meters)} m`;
  }
  return `${meters.toFixed(1)} m`;
}

// Backwards-compatibility alias
export const formatGeoDistance = formatDistance;

/**
 * SimulatedPositionProvider
 * 
 * Provides simulated position telemetry relative to the configured SIMULATION_ORIGIN.
 * Pure software implementation; physical GPS hardware is disabled.
 */
export class SimulatedPositionProvider implements PositionProvider {
  private origin: GeoCoordinate;

  constructor(origin: GeoCoordinate = SIMULATION_ORIGIN) {
    this.origin = { ...origin };
  }

  getOrigin(): GeoCoordinate {
    return { ...this.origin };
  }

  setOrigin(origin: GeoCoordinate): void {
    this.origin = { ...origin };
  }

  isHardwareActive(): boolean {
    return false; // Physical GPS / NEO-6M is NOT connected or active
  }

  getProviderName(): string {
    return 'SimulatedPositionProvider (Software Simulation)';
  }

  getCurrentPosition(simPos?: SimCoordinate, simHeading = 0): PositionReading {
    const x = simPos?.x ?? 0.0;
    const y = simPos?.y ?? 0.0;
    const geo = this.simToGeo(x, y);
    return {
      latitude: geo.latitude,
      longitude: geo.longitude,
      heading: simHeadingToCompass(simHeading),
      timestamp: Date.now(),
      source: 'simulation',
    };
  }

  simToGeo(x: number, y: number): GeoCoordinate {
    return simMetersToGeo(x, y, this.origin);
  }

  geoToSim(lat: number, lon: number): SimCoordinate {
    return geoToSimMeters(lat, lon, this.origin);
  }
}

// Global default singleton instance
export const defaultPositionProvider: PositionProvider = new SimulatedPositionProvider();
