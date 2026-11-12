import React, { useState, useEffect, useMemo } from 'react';
import { 
  MapContainer, 
  TileLayer, 
  Marker, 
  Polyline, 
  Circle, 
  Popup, 
  Tooltip, 
  useMapEvents, 
  useMap 
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { 
  Compass, 
  MapPin, 
  Navigation, 
  Crosshair, 
  Layers 
} from 'lucide-react';
import { 
  defaultPositionProvider, 
  GeoCoordinate, 
  SIMULATION_ORIGIN,
  MAX_DESTINATION_DISTANCE_METERS,
  formatDistance,
  computeMetricDistance 
} from '../services/positionProvider';

// Configure Leaflet default marker icons to avoid Vite bundler path issues
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

export interface DestinationMapProps {
  currentPosition: { x: number; y: number };
  heading: number; // degrees: 0 = +X (East), 90 = +Y (North)
  destination: { x: number; y: number; name?: string } | null;
  destinationGeo?: GeoCoordinate | null; // Exact clicked geographic coordinate
  route: {
    waypoints: Array<{ x: number; y: number; sequence: number }>;
    total_distance: number;
  } | null;
  currentWaypointIndex: number;
  activeScenario?: string;
  disabled?: boolean;
  onSelectCoordinates: (x: number, y: number, geo?: GeoCoordinate) => void;
  onOutOfBoundsClick?: (x: number, y: number, geo: GeoCoordinate) => void;
  onClearDestination?: () => void;
}

/**
 * Creates custom HTML DivIcon for SpotMicro Robot with dynamic compass heading arrow
 * Compass heading: 0° = North (Up), 90° = East (Right), 180° = South (Down), 270° = West (Left)
 */
function createRobotIcon(compassHeading: number): L.DivIcon {
  return L.divIcon({
    className: 'spotmicro-robot-marker',
    html: `
      <div style="position: relative; width: 44px; height: 44px; display: flex; align-items: center; justify-content: center;">
        <!-- Heading Direction Radar Cone -->
        <div style="position: absolute; width: 50px; height: 50px; transform: rotate(${compassHeading}deg); pointer-events: none; transition: transform 0.2s ease;">
          <div style="width: 0; height: 0; border-left: 14px solid transparent; border-right: 14px solid transparent; border-top: 24px solid rgba(6, 182, 212, 0.4); margin: 0 auto; filter: drop-shadow(0 0 6px rgba(6, 182, 212, 0.8));"></div>
        </div>
        <!-- Robot Body Chassis -->
        <div style="position: relative; width: 30px; height: 30px; background: #0f172a; border: 2.5px solid #06b6d4; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 14px rgba(6, 182, 212, 0.7); transform: rotate(${compassHeading}deg); transition: transform 0.2s ease;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#22d3ee" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="12 2 19 21 12 17 5 21 12 2" fill="#06b6d4" />
          </svg>
        </div>
        <!-- Status Tag -->
        <div style="position: absolute; bottom: -13px; background: #0f172a; color: #38bdf8; font-size: 8px; font-weight: bold; font-family: monospace; padding: 1px 4px; border-radius: 4px; border: 1px solid #0284c7; white-space: nowrap; box-shadow: 0 2px 4px rgba(0,0,0,0.6);">
          ROBOT
        </div>
      </div>
    `,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    popupAnchor: [0, -22],
  });
}

/**
 * Creates custom HTML DivIcon for Destination Target Pin
 */
function createDestinationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'spotmicro-dest-marker',
    html: `
      <div style="position: relative; width: 36px; height: 42px; display: flex; flex-direction: column; align-items: center;">
        <div style="position: absolute; top: -3px; width: 32px; height: 32px; border-radius: 50%; border: 2px solid #10b981; animation: ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite; opacity: 0.75;"></div>
        <svg width="32" height="38" viewBox="0 0 24 24" fill="#10b981" stroke="#064e3b" stroke-width="1.5" style="filter: drop-shadow(0 4px 6px rgba(0,0,0,0.6));">
          <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z" />
        </svg>
        <div style="position: absolute; bottom: -11px; background: #064e3b; color: #ecfdf5; font-size: 8.5px; font-weight: bold; font-family: monospace; padding: 1px 5px; border-radius: 4px; border: 1px solid #34d399; white-space: nowrap; box-shadow: 0 2px 4px rgba(0,0,0,0.6);">
          DEST
        </div>
      </div>
    `,
    iconSize: [36, 42],
    iconAnchor: [18, 38],
    popupAnchor: [0, -38],
  });
}

/**
 * Creates custom HTML DivIcon for Waypoints with active highlight
 */
function createWaypointIcon(seq: number, isCurrent: boolean, isPassed: boolean): L.DivIcon {
  const bg = isCurrent ? '#06b6d4' : isPassed ? '#10b981' : '#3b82f6';
  const border = isCurrent ? '#22d3ee' : isPassed ? '#34d399' : '#93c5fd';
  return L.divIcon({
    className: 'spotmicro-wp-marker',
    html: `
      <div style="position: relative; width: 24px; height: 24px; display: flex; align-items: center; justify-content: center;">
        ${isCurrent ? '<div style="position: absolute; width: 30px; height: 30px; border-radius: 50%; border: 2px solid #06b6d4; animation: ping 1s cubic-bezier(0, 0, 0.2, 1) infinite; opacity: 0.85;"></div>' : ''}
        <div style="width: 22px; height: 22px; background: ${bg}; border: 2px solid ${border}; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white; font-size: 10px; font-weight: bold; font-family: monospace; box-shadow: 0 2px 4px rgba(0,0,0,0.6); transition: all 0.3s ease;">
          W${seq}
        </div>
      </div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
  });
}

/**
 * Creates custom HTML DivIcon for simulated obstacle scenarios
 */
function createObstacleIcon(label: string, type: string): L.DivIcon {
  const iconSvg =
    type === 'person'
      ? '<circle cx="12" cy="7" r="4" fill="#f59e0b"/><path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" fill="none" stroke="#f59e0b" stroke-width="2.5"/>'
      : type === 'stairs'
      ? '<path d="M4 19h4v-4h4v-4h4V7h4" fill="none" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round"/>'
      : '<polygon points="12,2 22,20 2,20" fill="#f59e0b" stroke="#78350f" stroke-width="1.5"/><line x1="12" y1="9" x2="12" y2="13" stroke="#000" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1" fill="#000"/>';

  return L.divIcon({
    className: 'spotmicro-obstacle-marker',
    html: `
      <div style="position: relative; width: 32px; height: 32px; display: flex; flex-direction: column; align-items: center; justify-content: center;">
        <div style="position: absolute; width: 36px; height: 36px; border-radius: 50%; border: 2px dashed #f59e0b; animation: pulse 2s infinite;"></div>
        <svg width="24" height="24" viewBox="0 0 24 24" style="filter: drop-shadow(0 2px 4px rgba(0,0,0,0.6));">
          ${iconSvg}
        </svg>
        <div style="position: absolute; bottom: -12px; background: #451a03; color: #fef3c7; font-size: 8px; font-weight: bold; font-family: monospace; padding: 1px 4px; border-radius: 3px; border: 1px solid #f59e0b; white-space: nowrap; box-shadow: 0 2px 4px rgba(0,0,0,0.6);">
          ${label}
        </div>
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
  });
}

/**
 * Map Click Event Listener Sub-component
 */
interface MapClickHandlerProps {
  onMapClick: (lat: number, lon: number) => void;
  onMouseMove: (lat: number, lon: number) => void;
  disabled: boolean;
}

const MapClickHandler: React.FC<MapClickHandlerProps> = ({ onMapClick, onMouseMove, disabled }) => {
  useMapEvents({
    click(e) {
      if (disabled) return;
      onMapClick(e.latlng.lat, e.latlng.lng);
    },
    mousemove(e) {
      onMouseMove(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
};

/**
 * Programmatic View Controller Sub-component
 */
interface MapViewControllerProps {
  centerTarget: [number, number] | null;
  boundsTarget: L.LatLngBoundsExpression | null;
  zoomTarget?: number;
}

const MapViewController: React.FC<MapViewControllerProps> = ({ centerTarget, boundsTarget, zoomTarget }) => {
  const map = useMap();

  useEffect(() => {
    if (boundsTarget) {
      map.fitBounds(boundsTarget, { padding: [40, 40], maxZoom: 19 });
    } else if (centerTarget) {
      map.setView(centerTarget, zoomTarget ?? map.getZoom(), { animate: true });
    }
  }, [centerTarget, boundsTarget, zoomTarget, map]);

  return null;
};

/**
 * Real Geographic Interactive Map Component (Leaflet + OpenStreetMap)
 */
export const DestinationMap: React.FC<DestinationMapProps> = ({
  currentPosition,
  heading,
  destination,
  destinationGeo,
  route,
  currentWaypointIndex,
  activeScenario = 'destination_nominal',
  disabled = false,
  onSelectCoordinates,
  onOutOfBoundsClick,
  onClearDestination,
}) => {
  const origin = useMemo(() => defaultPositionProvider.getOrigin(), []);
  const [hoverGeo, setHoverGeo] = useState<GeoCoordinate | null>(null);

  // View control triggers (only activated by explicit user action)
  const [centerTarget, setCenterTarget] = useState<[number, number] | null>(null);
  const [boundsTarget, setBoundsTarget] = useState<L.LatLngBoundsExpression | null>(null);

  // Convert simulated robot X/Y position to Geographic Coordinates (Lat/Lon)
  const robotPos = useMemo(() => {
    return defaultPositionProvider.getCurrentPosition(
      { x: currentPosition?.x ?? 0.0, y: currentPosition?.y ?? 0.0 },
      heading ?? 0.0
    );
  }, [currentPosition, heading]);

  // Destination Marker geographic coordinate
  // Priority: 1. Exact clicked latitude/longitude 2. Derived from simulation X/Y
  const destMarkerPos = useMemo<[number, number] | null>(() => {
    if (destinationGeo) {
      return [destinationGeo.latitude, destinationGeo.longitude];
    }
    if (destination) {
      const g = defaultPositionProvider.simToGeo(destination.x, destination.y);
      return [g.latitude, g.longitude];
    }
    return null;
  }, [destinationGeo, destination]);

  // Convert planned route waypoints to Geographic Coordinates
  const waypointsGeo = useMemo(() => {
    if (!route || !route.waypoints) return [];
    return route.waypoints.map((wp) => ({
      ...defaultPositionProvider.simToGeo(wp.x, wp.y),
      sequence: wp.sequence,
    }));
  }, [route]);

  // Leaflet Polyline coordinates: Robot -> Waypoints -> Destination
  const polylinePositions = useMemo<[number, number][]>(() => {
    if (!route || !route.waypoints || route.waypoints.length === 0) return [];
    const pts: [number, number][] = [[robotPos.latitude, robotPos.longitude]];
    waypointsGeo.forEach((wp) => pts.push([wp.latitude, wp.longitude]));
    if (destMarkerPos) {
      pts.push(destMarkerPos);
    }
    return pts;
  }, [robotPos, waypointsGeo, destMarkerPos, route]);

  // Simulated Obstacle based on active scenario (Section 10)
  const obstacleGeo = useMemo(() => {
    if (!activeScenario || activeScenario === 'destination_nominal' || activeScenario === 'destination_arrival') {
      return null;
    }

    const robX = currentPosition?.x ?? 0.0;
    const robY = currentPosition?.y ?? 0.0;
    const headingRad = ((heading ?? 0.0) * Math.PI) / 180.0;

    let ox = robX;
    let oy = robY;
    let label = 'Obstacle';
    let type = 'obstacle';

    if (activeScenario === 'destination_obstacle_front' || activeScenario === 'obstacle_center') {
      ox = robX + 1.8 * Math.cos(headingRad);
      oy = robY + 1.8 * Math.sin(headingRad);
      label = 'Front Obstacle (<30cm)';
    } else if (activeScenario === 'destination_obstacle_left') {
      const a = headingRad + Math.PI / 2;
      ox = robX + 1.4 * Math.cos(a);
      oy = robY + 1.4 * Math.sin(a);
      label = 'Left Flank (18cm)';
    } else if (activeScenario === 'destination_obstacle_right') {
      const a = headingRad - Math.PI / 2;
      ox = robX + 1.4 * Math.cos(a);
      oy = robY + 1.4 * Math.sin(a);
      label = 'Right Flank (18cm)';
    } else if (activeScenario === 'destination_person_center' || activeScenario === 'destination_person_ahead' || activeScenario === 'person_ahead') {
      ox = robX + 2.2 * Math.cos(headingRad);
      oy = robY + 2.2 * Math.sin(headingRad);
      label = 'Person in Path (Safety Stop)';
      type = 'person';
    } else if (activeScenario === 'destination_stairs_ahead') {
      ox = robX + 2.0 * Math.cos(headingRad);
      oy = robY + 2.0 * Math.sin(headingRad);
      label = 'Stairs Hazard (Cliff Stop)';
      type = 'stairs';
    } else if (activeScenario === 'destination_sensor_failure' || activeScenario === 'sensor_fault') {
      label = 'Sensor Fault (Rule 9 WAIT)';
      type = 'sensor_fault';
    }

    const geo = defaultPositionProvider.simToGeo(ox, oy);
    return { ...geo, label, type };
  }, [activeScenario, currentPosition, heading]);

  // Handle map click: get exact Lat/Lon, convert to local X/Y meters, validate bounds WITHOUT clamping
  const handleMapClick = (lat: number, lon: number) => {
    if (disabled) return;
    const sim = defaultPositionProvider.geoToSim(lat, lon);

    // Circular radial operating boundary (1.5 km radius)
    const radialDistance = Math.hypot(sim.x, sim.y);

    if (radialDistance > MAX_DESTINATION_DISTANCE_METERS) {
      // Reject with clear message instead of silently clamping (Section 7 & 8)
      if (onOutOfBoundsClick) {
        onOutOfBoundsClick(sim.x, sim.y, { latitude: lat, longitude: lon });
      }
      return;
    }

    // Inside allowed simulation area -> accept exact coordinates
    onSelectCoordinates(sim.x, sim.y, { latitude: lat, longitude: lon });
  };

  // View actions
  const handleCenterOnRobot = () => {
    setBoundsTarget(null);
    setCenterTarget([robotPos.latitude, robotPos.longitude]);
  };

  const handleCenterOnDestination = () => {
    if (destMarkerPos) {
      setBoundsTarget(null);
      setCenterTarget(destMarkerPos);
    }
  };

  const handleFitRoute = () => {
    if (polylinePositions.length >= 2) {
      setCenterTarget(null);
      const bounds = L.latLngBounds(polylinePositions);
      setBoundsTarget(bounds);
    } else if (destMarkerPos) {
      const bounds = L.latLngBounds([[robotPos.latitude, robotPos.longitude], destMarkerPos]);
      setBoundsTarget(bounds);
    }
  };

  return (
    <div className="flex flex-col gap-2 w-full select-none">
      {/* Top Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between text-xs font-mono text-slate-600 bg-slate-100/90 px-3 py-1.5 rounded-xl border border-slate-200 gap-2">
        <div className="flex items-center gap-2">
          <Layers className="w-3.5 h-3.5 text-fiery-teal" />
          <span className="font-semibold text-slate-800 uppercase tracking-wide">
            OpenStreetMap Interactive Navigation
          </span>
          <span className="text-[10px] text-slate-500 hidden sm:inline">
            (Tap anywhere within 1.5 km simulation radius to set destination)
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Real-time Cursor Coordinates */}
          <div className="hidden md:flex items-center gap-1.5 bg-white px-2.5 py-0.5 rounded border border-slate-300 text-[11px] text-slate-700 shadow-2xs">
            <Crosshair className="w-3 h-3 text-fiery-teal" />
            <span>
              {hoverGeo
                ? `Lat: ${hoverGeo.latitude.toFixed(6)}, Lon: ${hoverGeo.longitude.toFixed(6)}`
                : 'Hover to inspect'}
            </span>
          </div>

          {/* Quick View Navigation Controls */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleCenterOnRobot}
              className="px-2 py-0.5 rounded text-[10px] font-bold transition border bg-white hover:bg-slate-50 text-slate-700 border-slate-300 shadow-2xs"
              title="Center view on SpotMicro robot"
            >
              Robot
            </button>
            {destMarkerPos && (
              <button
                type="button"
                onClick={handleCenterOnDestination}
                className="px-2 py-0.5 rounded text-[10px] font-bold transition border bg-white hover:bg-slate-50 text-emerald-700 border-emerald-300 shadow-2xs"
                title="Center view on destination"
              >
                Target
              </button>
            )}
            {(polylinePositions.length >= 2 || destMarkerPos) && (
              <button
                type="button"
                onClick={handleFitRoute}
                className="px-2 py-0.5 rounded text-[10px] font-bold transition border bg-fiery-teal/10 hover:bg-fiery-teal/20 text-fiery-teal-800 border-fiery-teal/40 shadow-2xs"
                title="Fit full route in view"
              >
                Fit Route
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Leaflet OpenStreetMap Container */}
      <div className="relative w-full h-[440px] rounded-2xl overflow-hidden border border-slate-700 shadow-inner bg-slate-900">
        <MapContainer
          center={[origin.latitude, origin.longitude]}
          zoom={15}
          minZoom={12}
          maxZoom={19}
          scrollWheelZoom={true}
          style={{ height: '100%', width: '100%', zIndex: 0 }}
        >
          {/* OpenStreetMap Tile Layer with Required Attribution */}
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />

          {/* Map Click & Mouse Movement Listener */}
          <MapClickHandler
            onMapClick={handleMapClick}
            onMouseMove={(lat, lon) => setHoverGeo({ latitude: lat, longitude: lon })}
            disabled={disabled}
          />

          {/* View Controller for User-triggered pan / zoom */}
          <MapViewController
            centerTarget={centerTarget}
            boundsTarget={boundsTarget}
          />

          {/* Simulation Geofence Boundary (1.5 km radius circle around simulation origin) */}
          <Circle
            center={[origin.latitude, origin.longitude]}
            radius={MAX_DESTINATION_DISTANCE_METERS}
            pathOptions={{
              color: '#06b6d4',
              weight: 1.5,
              dashArray: '6, 8',
              fillColor: '#06b6d4',
              fillOpacity: 0.04,
            }}
          >
            <Tooltip direction="top" opacity={0.8} permanent={false}>
              <span className="font-mono text-xs">Simulation Geofence (1.5 km Radius)</span>
            </Tooltip>
          </Circle>

          {/* Planned Route Polyline */}
          {polylinePositions.length >= 2 && (
            <Polyline
              positions={polylinePositions}
              pathOptions={{
                color: '#06b6d4',
                weight: 3.5,
                dashArray: '8, 8',
                opacity: 0.9,
              }}
            />
          )}

          {/* Waypoint Markers */}
          {waypointsGeo.map((wp, idx) => {
            const isCurrent = idx === currentWaypointIndex;
            const isPassed = idx < currentWaypointIndex;
            return (
              <Marker
                key={`wp-${idx}`}
                position={[wp.latitude, wp.longitude]}
                icon={createWaypointIcon(wp.sequence ?? idx + 1, isCurrent, isPassed)}
              >
                <Popup>
                  <div className="font-mono text-xs space-y-1">
                    <div className="font-bold text-slate-800">Waypoint {wp.sequence ?? idx + 1}</div>
                    <div className="text-slate-600">Lat: {wp.latitude.toFixed(6)}</div>
                    <div className="text-slate-600">Lon: {wp.longitude.toFixed(6)}</div>
                    <div className="text-[10px] text-fiery-teal">
                      {isCurrent ? '• Active Waypoint' : isPassed ? '✓ Visited' : 'Pending'}
                    </div>
                  </div>
                </Popup>
              </Marker>
            );
          })}

          {/* Destination Target Marker (Placed exactly at clicked geographic coordinates) */}
          {destMarkerPos && (
            <Marker position={destMarkerPos} icon={createDestinationIcon()}>
              <Popup>
                <div className="font-mono text-xs space-y-1">
                  <div className="font-bold text-emerald-800 uppercase flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Destination Target</span>
                  </div>
                  <div className="text-slate-700">Lat: {destMarkerPos[0].toFixed(6)}</div>
                  <div className="text-slate-700">Lon: {destMarkerPos[1].toFixed(6)}</div>
                  <div className="text-slate-500 text-[10px]">
                    Local: X: {destination?.x.toFixed(1)}m, Y: {destination?.y.toFixed(1)}m
                  </div>
                  <div className="text-emerald-700 font-semibold text-[11px] pt-1">
                    Distance: {destination ? formatDistance(computeMetricDistance(currentPosition, destination)) : '0.0 m'}
                  </div>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Simulated Obstacle Hazard Marker (Section 10) */}
          {obstacleGeo && (
            <Marker
              position={[obstacleGeo.latitude, obstacleGeo.longitude]}
              icon={createObstacleIcon(obstacleGeo.label, obstacleGeo.type)}
            >
              <Popup>
                <div className="font-mono text-xs space-y-1">
                  <div className="font-bold text-amber-800 uppercase">Simulated Hazard</div>
                  <div className="text-slate-700">{obstacleGeo.label}</div>
                  <div className="text-[10px] text-slate-500">
                    Lat: {obstacleGeo.latitude.toFixed(6)}, Lon: {obstacleGeo.longitude.toFixed(6)}
                  </div>
                </div>
              </Popup>
            </Marker>
          )}

          {/* SpotMicro Robot Marker (Simulated Position with Compass Heading) */}
          <Marker position={[robotPos.latitude, robotPos.longitude]} icon={createRobotIcon(robotPos.heading)}>
            <Popup>
              <div className="font-mono text-xs space-y-1">
                <div className="font-bold text-cyan-800 uppercase flex items-center gap-1">
                  <Navigation className="w-3.5 h-3.5 text-cyan-600" />
                  <span>SpotMicro (Simulated Position)</span>
                </div>
                <div className="text-slate-700">Lat: {robotPos.latitude.toFixed(6)}</div>
                <div className="text-slate-700">Lon: {robotPos.longitude.toFixed(6)}</div>
                <div className="text-slate-500 text-[10px]">
                  Local: X: {(currentPosition?.x ?? 0.0).toFixed(1)}m, Y: {(currentPosition?.y ?? 0.0).toFixed(1)}m
                </div>
                <div className="text-slate-600 text-[10px]">
                  Compass Heading: {robotPos.heading.toFixed(0)}°
                </div>
                <div className="text-[9px] text-amber-700 font-semibold pt-1">
                  [SOFTWARE-ONLY SIMULATION • NO PHYSICAL GPS]
                </div>
              </div>
            </Popup>
          </Marker>
        </MapContainer>

        {/* Map Corner Indicators Overlay */}
        <div className="absolute top-2 left-2 pointer-events-none flex flex-col gap-1 z-1000">
          <div className="flex items-center gap-1.5 bg-slate-900/85 backdrop-blur-xs px-2.5 py-1 rounded-lg border border-slate-700/70 font-mono text-[10px] text-cyan-400 shadow-md">
            <Compass className="w-3.5 h-3.5 text-cyan-400" />
            <span>Heading: {robotPos.heading.toFixed(0)}°</span>
          </div>
          <div className="bg-slate-900/85 backdrop-blur-xs px-2.5 py-0.5 rounded border border-slate-700/70 font-mono text-[9px] text-slate-400 shadow-sm">
            GPS Source: SIMULATED GPS ({defaultPositionProvider.getProviderName()})
          </div>
        </div>

        {/* Instructions Overlay on Mobile */}
        <div className="absolute bottom-2 right-2 pointer-events-none z-1000">
          <div className="bg-slate-900/85 backdrop-blur-xs px-2.5 py-1 rounded-lg border border-slate-700/70 font-mono text-[10px] text-slate-300 shadow-md">
            Click map to set destination
          </div>
        </div>
      </div>

      {/* Map Legend & Clear Action */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-[11px] font-mono text-slate-500">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-500 inline-block" />
            <span>SpotMicro (Simulated GPS)</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
            <span>Destination (Target)</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" />
            <span>Waypoints</span>
          </span>
          {obstacleGeo && (
            <span className="flex items-center gap-1 text-amber-600 font-semibold">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" />
              <span>Simulated Hazard</span>
            </span>
          )}
        </div>

        {onClearDestination && (destination || destinationGeo) && (
          <button
            type="button"
            onClick={onClearDestination}
            disabled={disabled}
            className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold underline disabled:opacity-40"
          >
            Clear Destination
          </button>
        )}
      </div>
    </div>
  );
};
