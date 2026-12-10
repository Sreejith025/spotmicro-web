export type TabType = 'overview' | 'control' | 'vision' | 'sensors' | 'logs' | 'settings';

export interface BatteryInfo {
  voltage: number;
  percentage: number;
  status: 'nominal' | 'warning' | 'critical';
  simulated: boolean;
}

export type AutoModeState = 'DISABLED' | 'READY' | 'ACTIVE' | 'STOPPED' | 'BLOCKED';

export interface AutoModeStatus {
  enabled: boolean;
  state: AutoModeState;
  ai_detection: boolean;
  auto_navigation: boolean;
  movement_authority: boolean;
  safety_state: 'SAFE' | 'STOPPED' | 'BLOCKED';
  current_command: string;
  scenario: string;
  mode: string;
  hardware_active: boolean;
  simulated: boolean;
  timestamp?: number;
}

export type DestinationAutoState =
  | 'IDLE'
  | 'DESTINATION_SELECTED'
  | 'ROUTE_PLANNED'
  | 'NAVIGATING'
  | 'OBSTACLE_AVOIDANCE'
  | 'ARRIVED'
  | 'STOPPED'
  | 'BLOCKED';

export interface Position2D {
  x: number;
  y: number;
}

export interface SimulatedDestination {
  id: string;
  name: string;
  position: Position2D;
  description?: string;
}

export interface WaypointItem {
  x: number;
  y: number;
  sequence: number;
}

export interface RoutePlan {
  destination_id: string;
  waypoints: WaypointItem[];
  total_distance: number;
}

export interface DestinationAutoStatus {
  enabled: boolean;
  state: DestinationAutoState;
  destination: SimulatedDestination | null;
  current_position: Position2D;
  heading: number;
  route: RoutePlan | null;
  current_waypoint: WaypointItem | null;
  current_waypoint_index: number;
  total_waypoints: number;
  distance_remaining: number;
  route_progress: number;
  arrival_threshold: number;
  current_command: string;
  safety_state: 'SAFE' | 'STOPPED' | 'BLOCKED';
  movement_authority: boolean;
  mode: string;
  hardware_active: boolean;
  simulated: boolean;
  active_scenario: string;
  timestamp?: number;
}

export interface RobotStatus {
  connected: boolean;
  robot_connected?: boolean;
  robot_id?: string | null;
  mode: string;
  hardware_enabled?: boolean;
  hardware_ready?: boolean;
  hardware_active: boolean;
  camera_enabled?: boolean;
  camera_online?: boolean;
  ultrasonic_enabled?: boolean;
  ultrasonic_online?: boolean;
  safety_state?: string;
  emergency_stop: boolean;
  current_posture: 'stand' | 'sit' | 'walking' | 'stopped';
  last_command: string;
  last_command_timestamp: number;
  command_timeout_s: number;
  active_scenario: string;
  camera_status?: string;
  model_status: string;
  battery: BatteryInfo;
  auto_mode?: AutoModeStatus;
  destination_auto?: DestinationAutoStatus;
  simulated: boolean;
  label: string;
  timestamp: number;
}

export function isHardwareControlActive(status: RobotStatus | null | undefined): boolean {
  if (!status) return false;
  return (
    status.robot_connected === true &&
    status.hardware_enabled === true &&
    status.hardware_ready === true &&
    status.hardware_active === true &&
    status.emergency_stop === false &&
    status.safety_state === 'SAFE'
  );
}

export function getDashboardModeInfo(status: RobotStatus | null | undefined) {
  const hardwareActive = isHardwareControlActive(status);
  const emergencyStop = status?.emergency_stop === true;
  return {
    hardwareActive,
    emergencyStop,
    modeBadge: hardwareActive ? 'HARDWARE' : 'SIMULATED',
    bannerBadge: hardwareActive ? 'HARDWARE CONNECTED' : 'SIMULATED ONLY',
    controlBadge: hardwareActive ? 'HARDWARE CONTROL' : 'SIMULATED ONLY',
    modeTitle: hardwareActive ? 'HARDWARE' : 'SIMULATION',
  };
}

export interface SensorReading {
  distance_cm: number | null;
  valid: boolean;
  unit: string;
  simulated: boolean;
}

export interface UltrasonicTelemetry {
  front: SensorReading;
  left: SensorReading;
  right: SensorReading;
  rear: SensorReading;
}

export interface IMUTelemetry {
  roll: number | null;
  pitch: number | null;
  heading: number | null;
  is_stable: boolean;
  unit: string;
  simulated: boolean;
}

export interface TelemetryData {
  ultrasonic: UltrasonicTelemetry;
  imu: IMUTelemetry;
  battery: BatteryInfo;
  simulated: boolean;
  label: string;
  timestamp: number;
}

export interface DetectionItem {
  class: string;
  confidence: number;
  bbox: [number, number, number, number];
}

export interface AIDecision {
  command: string;
  reason: string;
  sub_action?: string | null;
  timestamp: number;
  telemetry?: Record<string, any>;
}

export interface NavigationData {
  decision: AIDecision;
  detections: DetectionItem[];
  inference_latency_ms: number;
  fps: number;
  camera_online: boolean;
  camera_live?: boolean;
  camera_backend?: string | null;
  model_loaded: boolean;
  simulated: boolean;
  label: string;
  timestamp: number;
}

export interface LiveVisionFrame {
  camera_live: boolean;
  camera_online: boolean;
  simulated: boolean;
  stale?: boolean;
  robot_id?: string;
  frame_b64: string | null;
  mime_type: string | null;
  width?: number;
  height?: number;
  camera_backend?: string | null;
  fps?: number;
  inference_latency_ms?: number;
  model_loaded?: boolean;
  detections?: DetectionItem[];
  decision?: AIDecision | null;
  reason?: string;
  timestamp: number;
  receivedAtMs?: number;
}

export type VisionCameraState = 'LIVE' | 'CONNECTING' | 'OFFLINE' | 'SIMULATED';

export function getVisionViewState(
  visionFrame: LiveVisionFrame | null | undefined,
  status?: RobotStatus | null,
  nowMs: number = Date.now(),
  maxAgeMs: number = 6000
) {
  const notTimedOut =
    visionFrame?.receivedAtMs === undefined ||
    nowMs - visionFrame.receivedAtMs <= maxAgeMs;

  const isLiveCamera = Boolean(
    visionFrame &&
      visionFrame.camera_live === true &&
      visionFrame.camera_online === true &&
      visionFrame.simulated === false &&
      visionFrame.stale !== true &&
      typeof visionFrame.frame_b64 === 'string' &&
      visionFrame.frame_b64.length > 0 &&
      notTimedOut
  );

  const robotConnected = Boolean(status?.robot_connected ?? status?.connected);
  const cameraEnabled = Boolean(status?.camera_enabled);
  const statusUpper = String(status?.camera_status || '').toUpperCase();

  let cameraState: VisionCameraState;
  if (isLiveCamera) {
    cameraState = 'LIVE';
  } else if (
    robotConnected &&
    (statusUpper === 'CONNECTING' || (cameraEnabled && !visionFrame?.stale && !visionFrame))
  ) {
    cameraState = 'CONNECTING';
  } else if (
    robotConnected &&
    (cameraEnabled || Boolean(visionFrame?.stale) || (visionFrame && visionFrame.simulated === false && !notTimedOut))
  ) {
    cameraState = 'OFFLINE';
  } else if (visionFrame?.stale || (visionFrame && !notTimedOut && visionFrame.simulated === false)) {
    cameraState = 'OFFLINE';
  } else {
    cameraState = 'SIMULATED';
  }

  const backendTag = (visionFrame?.camera_backend || 'CSI').toUpperCase();
  const cameraStatusLabel =
    cameraState === 'LIVE'
      ? `LIVE (${backendTag})`
      : cameraState === 'CONNECTING'
        ? 'CONNECTING'
        : cameraState === 'OFFLINE'
          ? visionFrame?.stale || !notTimedOut
            ? 'OFFLINE (STALE)'
            : 'OFFLINE'
          : 'SIMULATED (NO CAMERA)';

  const modeBadge =
    cameraState === 'LIVE'
      ? 'LIVE CAMERA'
      : cameraState === 'CONNECTING'
        ? 'CAMERA CONNECTING'
        : cameraState === 'OFFLINE'
          ? 'CAMERA OFFLINE'
          : 'SIMULATED';

  const previewBadge =
    cameraState === 'LIVE'
      ? 'LIVE PI CAMERA'
      : cameraState === 'CONNECTING'
        ? 'SYNTHETIC PREVIEW (CONNECTING)'
        : cameraState === 'OFFLINE'
          ? 'SYNTHETIC PREVIEW (OFFLINE)'
          : 'SYNTHETIC PREVIEW';

  return {
    cameraState,
    isLiveCamera,
    modeBadge,
    previewBadge,
    cameraStatusLabel,
  };
}

export interface UltrasonicDirectionReading {
  distance_cm: number | null;
  valid: boolean;
  status: string;
  obstacle_warning: boolean;
  unit: string;
  simulated: boolean;
  connector?: string;
  trig_pin?: number;
  echo_pin?: number;
}

export interface LiveUltrasonicTelemetry {
  connected: boolean;
  online: boolean;
  stale?: boolean;
  simulated: boolean;
  status: string;
  robot_id?: string;
  front_distance_cm: number | null;
  rear_distance_cm: number | null;
  left_distance_cm: number | null;
  right_distance_cm: number | null;
  sensors: {
    front: UltrasonicDirectionReading;
    rear: UltrasonicDirectionReading;
    left: UltrasonicDirectionReading;
    right: UltrasonicDirectionReading;
  };
  sensor_status?: {
    enabled?: boolean;
    connected?: boolean;
    state?: string;
    online_count?: number;
    total_sensors?: number;
  };
  obstacle_threshold_cm: number;
  obstacle_detected?: boolean;
  reason?: string;
  timestamp: number;
  receivedAtMs?: number;
}

export type UltrasonicConnectionState =
  | 'LIVE'
  | 'DEGRADED'
  | 'CONNECTING'
  | 'UNAVAILABLE'
  | 'OFFLINE'
  | 'SIMULATED';

export function getUltrasonicMonitorState(
  liveUltrasonic: LiveUltrasonicTelemetry | null | undefined,
  status?: RobotStatus | null,
  nowMs: number = Date.now(),
  maxAgeMs: number = 6000
): {
  connectionState: UltrasonicConnectionState;
  isLive: boolean;
  statusLabel: string;
  onlineCount: number;
} {
  const robotConnected = Boolean(status?.robot_connected ?? status?.connected);
  const ultrasonicEnabled = Boolean(status?.ultrasonic_enabled);

  const notTimedOut =
    liveUltrasonic?.receivedAtMs === undefined ||
    nowMs - liveUltrasonic.receivedAtMs <= maxAgeMs;

  if (
    liveUltrasonic &&
    liveUltrasonic.simulated === false &&
    liveUltrasonic.connected === true &&
    liveUltrasonic.stale !== true &&
    notTimedOut
  ) {
    const dirs = ['front', 'rear', 'left', 'right'] as const;
    const onlineCount = dirs.filter((d) => liveUltrasonic.sensors?.[d]?.valid).length;
    if (onlineCount === 4) {
      return {
        connectionState: 'LIVE',
        isLive: true,
        statusLabel: 'LIVE (4/4 ONLINE)',
        onlineCount,
      };
    }
    if (onlineCount > 0) {
      return {
        connectionState: 'DEGRADED',
        isLive: true,
        statusLabel: `DEGRADED (${onlineCount}/4 ONLINE)`,
        onlineCount,
      };
    }
    return {
      connectionState: 'UNAVAILABLE',
      isLive: false,
      statusLabel: 'UNAVAILABLE (0/4)',
      onlineCount: 0,
    };
  }

  if (
    liveUltrasonic?.stale ||
    (liveUltrasonic && !notTimedOut && liveUltrasonic.simulated === false)
  ) {
    return {
      connectionState: 'OFFLINE',
      isLive: false,
      statusLabel: 'OFFLINE (STALE)',
      onlineCount: 0,
    };
  }

  if (robotConnected && ultrasonicEnabled) {
    return {
      connectionState: 'CONNECTING',
      isLive: false,
      statusLabel: 'CONNECTING',
      onlineCount: 0,
    };
  }

  if (liveUltrasonic && liveUltrasonic.status === 'DISCONNECTED') {
    return {
      connectionState: 'OFFLINE',
      isLive: false,
      statusLabel: 'DISCONNECTED',
      onlineCount: 0,
    };
  }

  return {
    connectionState: 'SIMULATED',
    isLive: false,
    statusLabel: 'SIMULATED PREVIEW',
    onlineCount: 0,
  };
}

export interface LogEntry {
  id: number;
  timestamp: number;
  time_str: string;
  category: 'command' | 'safety' | 'scenario' | 'timeout' | 'system' | 'auto' | 'destination';
  level: 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL' | 'NOTICE';
  message: string;
  simulated: boolean;
  metadata?: Record<string, any>;
}

export interface ScenarioInfo {
  key: string;
  name: string;
  description: string;
}

export interface ConfigData {
  mode: string;
  robot_connected?: boolean;
  hardware_enabled?: boolean;
  hardware_ready?: boolean;
  hardware_active: boolean;
  safety_state?: string;
  allowed_commands: string[];
  command_timeout_s: number;
  available_scenarios: ScenarioInfo[];
  safety_rules: string[];
  simulated: boolean;
  label: string;
}
