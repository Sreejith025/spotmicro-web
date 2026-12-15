import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Camera,
  CheckCircle2,
  Compass,
  Eye,
  MapPin,
  Navigation,
  Pause,
  Play,
  PowerOff,
  Radio,
  Route as RouteIcon,
  ShieldAlert,
  ShieldCheck,
  Square,
  XCircle,
} from 'lucide-react';
import {
  AutoModeStatus,
  DestinationAutoStatus,
  getDashboardModeInfo,
  getUltrasonicMonitorState,
  getVisionViewState,
  LiveUltrasonicTelemetry,
  LiveVisionFrame,
  NavigationData,
  RobotStatus,
  TelemetryData,
} from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { SimulatedBanner } from '../components/common/SimulatedBanner';
import { DestinationMap } from '../components/DestinationMap';
import {
  computeMetricDistance,
  defaultPositionProvider,
  formatDistance,
  GeoCoordinate,
} from '../services/positionProvider';
import {
  clearDestination,
  disableAutoMode,
  disableDestinationAuto,
  enableAutoMode,
  enableDestinationAuto,
  setAutoModeScenario,
  setDestinationAutoScenario,
  setDestinationCoordinates,
  startDestinationNavigation,
  stopDestinationNavigation,
} from '../services/api';

interface FullAutomationPageProps {
  status: RobotStatus | null;
  telemetry: TelemetryData | null;
  navigation: NavigationData | null;
  visionFrame: LiveVisionFrame | null;
  liveUltrasonic: LiveUltrasonicTelemetry | null;
  autoMode: AutoModeStatus | null;
  destinationAuto: DestinationAutoStatus | null;
  onRefreshStatus: () => void;
  onRefreshAutoMode: () => void;
  onRefreshDestinationAuto: () => void;
  onEmergencyStop: () => void;
  onResetEmergencyStop: () => void;
}

export const FullAutomationPage: React.FC<FullAutomationPageProps> = ({
  status,
  telemetry,
  navigation,
  visionFrame,
  liveUltrasonic,
  autoMode,
  destinationAuto,
  onRefreshStatus,
  onRefreshAutoMode,
  onRefreshDestinationAuto,
  onEmergencyStop,
  onResetEmergencyStop,
}) => {
  const [autonomousModeTab, setAutonomousModeTab] = useState<'free' | 'destination'>('free');
  const [isAutoSending, setIsAutoSending] = useState(false);
  const [isDestSending, setIsDestSending] = useState(false);
  const [selectedGeo, setSelectedGeo] = useState<GeoCoordinate | null>(null);
  const [feedback, setFeedback] = useState<{ success: boolean; msg: string; time: string } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!visionFrame?.camera_live && !liveUltrasonic?.connected) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [
    visionFrame?.camera_live,
    visionFrame?.receivedAtMs,
    liveUltrasonic?.connected,
    liveUltrasonic?.receivedAtMs,
  ]);

  const { emergencyStop: isEmergency } = getDashboardModeInfo(status);
  const { cameraState, isLiveCamera, modeBadge: visionModeBadge } = getVisionViewState(
    visionFrame,
    status,
    nowMs
  );
  const {
    connectionState: ultraState,
    isLive: ultraLive,
    statusLabel: ultraStatusLabel,
  } = getUltrasonicMonitorState(liveUltrasonic, status, nowMs);

  const isFreeEnabled = Boolean(autoMode?.enabled);
  const isDestEnabled = Boolean(destinationAuto?.enabled);
  const isDestNavigating =
    destinationAuto?.state === 'NAVIGATING' || destinationAuto?.state === 'OBSTACLE_AVOIDANCE';

  const currentAutomationEnabled =
    autonomousModeTab === 'free' ? isFreeEnabled : isDestEnabled;

  const currentNavStatus =
    autonomousModeTab === 'free'
      ? (autoMode?.state ?? 'UNAVAILABLE')
      : (destinationAuto?.state ?? 'UNAVAILABLE');

  const currentAuthority =
    autonomousModeTab === 'free'
      ? Boolean(autoMode?.movement_authority)
      : Boolean(destinationAuto?.movement_authority);

  const currentSafetyState = isEmergency
    ? 'ESTOP'
    : autonomousModeTab === 'free'
      ? (autoMode?.safety_state ?? 'UNAVAILABLE')
      : (destinationAuto?.safety_state ?? 'UNAVAILABLE');

  const currentCommand =
    autonomousModeTab === 'free'
      ? (autoMode?.current_command ?? 'STOP')
      : (destinationAuto?.current_command ?? 'STOP');

  const gpsHardwareActive = defaultPositionProvider.isHardwareActive();
  const hasSimPosition = Boolean(destinationAuto?.current_position);
  const robotPos = hasSimPosition
    ? defaultPositionProvider.getCurrentPosition(
        destinationAuto!.current_position,
        destinationAuto?.heading ?? 0
      )
    : null;

  const destPos = destinationAuto?.destination?.position
    ? selectedGeo ||
      defaultPositionProvider.simToGeo(
        destinationAuto.destination.position.x,
        destinationAuto.destination.position.y
      )
    : null;

  const refreshAllAuto = () => {
    onRefreshStatus();
    onRefreshAutoMode();
    onRefreshDestinationAuto();
  };

  const emitFeedback = (success: boolean, msg: string) => {
    setFeedback({ success, msg, time: new Date().toLocaleTimeString() });
  };

  // Unified Enable / Disable Automation
  const handleToggleAutomationEnabled = async () => {
    if (isAutoSending || isDestSending) return;
    if (autonomousModeTab === 'free') {
      setIsAutoSending(true);
      try {
        if (isFreeEnabled) {
          const res = await disableAutoMode();
          emitFeedback(true, res.message || 'Free Auto Mode disabled.');
        } else {
          const res = await enableAutoMode();
          emitFeedback(true, res.message || 'Free Auto Mode enabled.');
        }
        refreshAllAuto();
      } catch (err: any) {
        emitFeedback(false, err.message || 'Failed to toggle Free Auto Mode');
      } finally {
        setIsAutoSending(false);
      }
    } else {
      setIsDestSending(true);
      try {
        if (isDestEnabled) {
          const res = await disableDestinationAuto();
          emitFeedback(true, res.message || 'Destination Auto Mode disabled.');
        } else {
          const res = await enableDestinationAuto();
          emitFeedback(true, res.message || 'Destination Auto Mode enabled (standby).');
        }
        refreshAllAuto();
      } catch (err: any) {
        emitFeedback(false, err.message || 'Failed to toggle Destination Auto Mode');
      } finally {
        setIsDestSending(false);
      }
    }
  };

  // Unified Start / Pause / Stop Controls
  const handleStartAutomation = async () => {
    if (isEmergency || isAutoSending || isDestSending) return;
    if (autonomousModeTab === 'free') {
      setIsAutoSending(true);
      try {
        const res = await enableAutoMode();
        emitFeedback(true, res.message || 'Free Auto Mode started.');
        refreshAllAuto();
      } catch (err: any) {
        emitFeedback(false, err.message || 'Failed to start Free Auto Mode');
      } finally {
        setIsAutoSending(false);
      }
    } else {
      setIsDestSending(true);
      try {
        const res = await startDestinationNavigation();
        emitFeedback(true, res.message || 'Destination navigation started.');
        refreshAllAuto();
      } catch (err: any) {
        emitFeedback(false, err.message || 'Failed to start Destination Navigation');
      } finally {
        setIsDestSending(false);
      }
    }
  };

  const handlePauseAutomation = async () => {
    if (isAutoSending || isDestSending) return;
    if (autonomousModeTab === 'free') {
      setIsAutoSending(true);
      try {
        const res = await disableAutoMode();
        emitFeedback(true, res.message || 'Free Auto Mode paused (STOP).');
        refreshAllAuto();
      } catch (err: any) {
        emitFeedback(false, err.message || 'Failed to pause Free Auto Mode');
      } finally {
        setIsAutoSending(false);
      }
    } else {
      setIsDestSending(true);
      try {
        const res = await stopDestinationNavigation();
        emitFeedback(true, res.message || 'Destination navigation paused (route preserved).');
        refreshAllAuto();
      } catch (err: any) {
        emitFeedback(false, err.message || 'Failed to pause Destination Navigation');
      } finally {
        setIsDestSending(false);
      }
    }
  };

  const handleStopAutomation = async () => {
    if (isAutoSending || isDestSending) return;
    if (autonomousModeTab === 'free') {
      setIsAutoSending(true);
      try {
        const res = await disableAutoMode();
        emitFeedback(true, res.message || 'Free Auto Mode stopped & disabled.');
        refreshAllAuto();
      } catch (err: any) {
        emitFeedback(false, err.message || 'Failed to stop Free Auto Mode');
      } finally {
        setIsAutoSending(false);
      }
    } else {
      setIsDestSending(true);
      try {
        const res = await disableDestinationAuto();
        emitFeedback(true, res.message || 'Destination Auto Mode stopped & disabled.');
        refreshAllAuto();
      } catch (err: any) {
        emitFeedback(false, err.message || 'Failed to stop Destination Auto Mode');
      } finally {
        setIsDestSending(false);
      }
    }
  };

  const handleSelectFreeScenario = async (scenKey: string) => {
    try {
      await setAutoModeScenario(scenKey);
      emitFeedback(true, `Applied Free Auto scenario: ${scenKey}`);
      refreshAllAuto();
    } catch (err: any) {
      emitFeedback(false, err.message || `Failed to apply scenario ${scenKey}`);
    }
  };

  // Destination Auto Map Handlers
  const handleSelectMapCoordinates = async (x: number, y: number, geo?: GeoCoordinate) => {
    if (isEmergency || isDestSending) return;
    setIsDestSending(true);
    try {
      const geoText = geo
        ? ` [Lat: ${geo.latitude.toFixed(6)}, Lon: ${geo.longitude.toFixed(6)}]`
        : '';
      const res = await setDestinationCoordinates(x, y, undefined, false);
      if (geo) setSelectedGeo(geo);
      emitFeedback(
        true,
        res.message ||
          `Selected target at X: ${x.toFixed(1)}m, Y: ${y.toFixed(1)}m${geoText}. Click PLAN ROUTE to proceed.`
      );
      refreshAllAuto();
    } catch (err: any) {
      emitFeedback(false, err.message || `Failed to set destination (${x}, ${y})`);
    } finally {
      setIsDestSending(false);
    }
  };

  const handleOutOfBoundsClick = (x: number, y: number) => {
    const dist = Math.hypot(x, y);
    const distStr = dist >= 1000 ? `${(dist / 1000).toFixed(2)} km` : `${dist.toFixed(1)} m`;
    emitFeedback(
      false,
      `Destination outside 1.5 km simulation radius (${distStr} > 1.5 km; X: ${x.toFixed(1)}m, Y: ${y.toFixed(1)}m).`
    );
  };

  const handlePlanRoute = async () => {
    if (isEmergency || isDestSending) return;
    const target = destinationAuto?.destination?.position;
    if (!target) {
      emitFeedback(false, 'No destination selected. Click anywhere on the map first.');
      return;
    }
    setIsDestSending(true);
    try {
      const res = await setDestinationCoordinates(
        target.x,
        target.y,
        destinationAuto?.destination?.name,
        true
      );
      emitFeedback(true, res.message || 'Route planned. Click START to begin navigation.');
      refreshAllAuto();
    } catch (err: any) {
      emitFeedback(false, err.message || 'Failed to plan route.');
    } finally {
      setIsDestSending(false);
    }
  };

  const handleClearDestination = async () => {
    if (isDestSending) return;
    setIsDestSending(true);
    try {
      const res = await clearDestination();
      setSelectedGeo(null);
      emitFeedback(true, res.message || 'Destination cleared. Reset to IDLE.');
      refreshAllAuto();
    } catch (err: any) {
      emitFeedback(false, err.message || 'Failed to clear destination');
    } finally {
      setIsDestSending(false);
    }
  };

  const handleSelectDestScenario = async (scenKey: string) => {
    try {
      const res = await setDestinationAutoScenario(scenKey);
      emitFeedback(true, res.message || `Applied destination scenario: ${scenKey}`);
      refreshAllAuto();
    } catch (err: any) {
      emitFeedback(false, err.message || `Failed to set destination scenario ${scenKey}`);
    }
  };

  // Sensor data derivation (strictly never fabricating live readings)
  const useLiveSensors =
    ultraLive ||
    ultraState === 'OFFLINE' ||
    ultraState === 'UNAVAILABLE' ||
    ultraState === 'CONNECTING';

  const ultrasonicDirections = [
    { key: 'front' as const, label: 'Front (J7)' },
    { key: 'rear' as const, label: 'Rear (J8)' },
    { key: 'left' as const, label: 'Left (J9)' },
    { key: 'right' as const, label: 'Right (J10)' },
  ];

  const sensorReadings = ultrasonicDirections.map((meta) => {
    const liveEntry = liveUltrasonic?.sensors?.[meta.key];
    const simEntry = telemetry?.ultrasonic?.[meta.key];
    const flatDist =
      meta.key === 'front'
        ? liveUltrasonic?.front_distance_cm
        : meta.key === 'rear'
          ? liveUltrasonic?.rear_distance_cm
          : meta.key === 'left'
            ? liveUltrasonic?.left_distance_cm
            : liveUltrasonic?.right_distance_cm;

    const distanceCm = useLiveSensors
      ? ultraLive
        ? (liveEntry?.distance_cm ?? flatDist ?? null)
        : null
      : (simEntry?.distance_cm ?? null);

    const valid = useLiveSensors
      ? ultraLive && Boolean(liveEntry?.valid ?? (distanceCm !== null && distanceCm !== undefined))
      : Boolean(simEntry?.valid && distanceCm !== null && distanceCm !== undefined);

    const sourceType: 'LIVE' | 'SIMULATED' | 'UNAVAILABLE' = useLiveSensors
      ? valid
        ? 'LIVE'
        : 'UNAVAILABLE'
      : valid
        ? 'SIMULATED'
        : 'UNAVAILABLE';

    return {
      ...meta,
      distanceCm,
      valid,
      sourceType,
      rawStatus: useLiveSensors
        ? (liveEntry?.status || ultraState.toLowerCase())
        : valid
          ? 'simulated'
          : 'unavailable',
    };
  });

  // IMU telemetry (no fabricated fallbacks when missing)
  const imu = telemetry?.imu;
  const imuAvailable =
    imu !== undefined &&
    imu !== null &&
    imu.roll !== null &&
    imu.roll !== undefined &&
    imu.pitch !== null &&
    imu.pitch !== undefined &&
    imu.heading !== null &&
    imu.heading !== undefined;
  const imuSimulated = imu?.simulated !== false;
  const roll = imuAvailable ? (imu!.roll as number) : null;
  const pitch = imuAvailable ? (imu!.pitch as number) : null;
  const heading = imuAvailable ? (imu!.heading as number) : null;
  const isTiltSafe =
    roll !== null && pitch !== null ? Math.abs(roll) <= 20.0 && Math.abs(pitch) <= 20.0 : null;

  // AI Vision & Detection status (live vs simulated vs unavailable)
  const visionDetections = isLiveCamera
    ? (visionFrame?.detections ?? [])
    : cameraState === 'SIMULATED'
      ? (navigation?.detections ?? [])
      : [];
  const visionDecision = isLiveCamera
    ? visionFrame?.decision
    : cameraState === 'SIMULATED'
      ? navigation?.decision
      : null;
  const visionFps = isLiveCamera
    ? (visionFrame?.fps ?? 0)
    : cameraState === 'SIMULATED'
      ? (navigation?.fps ?? null)
      : null;

  // Obstacle & Hazard Warnings
  const criticalSensors = sensorReadings.filter(
    (s) => s.valid && s.distanceCm !== null && s.distanceCm < 30.0
  );
  const cautionSensors = sensorReadings.filter(
    (s) => s.valid && s.distanceCm !== null && s.distanceCm >= 30.0 && s.distanceCm < 65.0
  );
  const unavailableSensors = sensorReadings.filter((s) => !s.valid);
  const hazardDetections = visionDetections.filter((d) =>
    ['person', 'stairs', 'obstacle'].includes(d.class.toLowerCase())
  );

  const hasCriticalWarning =
    criticalSensors.length > 0 ||
    hazardDetections.some((d) => ['person', 'stairs'].includes(d.class.toLowerCase())) ||
    isTiltSafe === false;
  const hasCautionWarning =
    cautionSensors.length > 0 ||
    unavailableSensors.length > 0 ||
    hazardDetections.length > 0;

  return (
    <div className="space-y-6">
      <SimulatedBanner status={status} />

      {/* Emergency Stop Alert Banner */}
      {isEmergency && (
        <div className="p-4 rounded-xl bg-fiery-crimson-50 border-2 border-fiery-crimson text-fiery-crimson-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-6 h-6 text-fiery-crimson flex-shrink-0" />
            <div>
              <h4 className="font-mono font-bold text-sm tracking-wider uppercase text-fiery-crimson-900">
                EMERGENCY STOP ENGAGED — AUTOMATION BLOCKED
              </h4>
              <p className="text-xs text-fiery-crimson-700 font-mono">
                Autonomous movement authority is revoked. Reset E-Stop before enabling automation.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onResetEmergencyStop}
            className="px-4 py-2 rounded-lg bg-fiery-crimson text-white font-mono font-bold text-xs uppercase tracking-wider hover:bg-fiery-crimson-600 transition shrink-0"
          >
            RESET E-STOP
          </button>
        </div>
      )}

      {/* Global Automation Master Bar: Mode Switcher, Enable/Disable, Start/Pause/Stop & E-STOP */}
      <Card
        title={
          <span className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-fiery-teal" />
            <span>Full Automation Command Center</span>
          </span>
        }
        subtitle="Autonomous Navigation, Movement Authority & Safety Telemetry"
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant={currentAutomationEnabled ? 'green' : 'slate'} pulse={currentAutomationEnabled}>
              {currentAutomationEnabled ? 'AUTOMATION ENABLED' : 'AUTOMATION DISABLED'}
            </Badge>
            {isEmergency ? (
              <button
                type="button"
                onClick={onResetEmergencyStop}
                className="px-3 py-1.5 rounded-full bg-fiery-amber hover:bg-fiery-amber-600 text-white font-mono font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 transition"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>RESET ESTOP</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onEmergencyStop}
                className="px-3 py-1.5 rounded-full bg-fiery-crimson hover:bg-fiery-crimson-600 text-white font-mono font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 transition shadow-sm"
              >
                <PowerOff className="w-3.5 h-3.5" />
                <span>E-STOP</span>
              </button>
            )}
          </div>
        }
      >
        <div className="space-y-4">
          {/* Mode Switcher + Enable/Disable + Start/Pause/Stop Controls */}
          <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl border border-slate-200 sm:min-w-[380px] gap-1">
              <button
                type="button"
                onClick={() => setAutonomousModeTab('free')}
                className={`py-2 px-2 sm:px-3 rounded-lg font-mono font-bold text-[11px] sm:text-xs uppercase tracking-wider transition flex items-center justify-center gap-1.5 min-w-0 ${
                  autonomousModeTab === 'free'
                    ? 'bg-white text-fiery-teal-700 shadow-xs border border-slate-200/80'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Bot className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="truncate">Free Auto</span>
              </button>
              <button
                type="button"
                onClick={() => setAutonomousModeTab('destination')}
                className={`py-2 px-2 sm:px-3 rounded-lg font-mono font-bold text-[11px] sm:text-xs uppercase tracking-wider transition flex items-center justify-center gap-1.5 min-w-0 ${
                  autonomousModeTab === 'destination'
                    ? 'bg-white text-fiery-teal-700 shadow-xs border border-slate-200/80'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Navigation className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="truncate">Destination Auto</span>
              </button>
            </div>

            {/* Enable/Disable & Start / Pause / Stop */}
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <button
                type="button"
                disabled={isEmergency || isAutoSending || isDestSending}
                onClick={handleToggleAutomationEnabled}
                className={`px-3.5 py-2 rounded-lg font-bold uppercase tracking-wider border transition disabled:opacity-40 disabled:cursor-not-allowed ${
                  currentAutomationEnabled
                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                }`}
              >
                {currentAutomationEnabled ? 'Disable Automation' : 'Enable Automation'}
              </button>

              <button
                type="button"
                disabled={
                  isEmergency ||
                  isAutoSending ||
                  isDestSending ||
                  (autonomousModeTab === 'free'
                    ? Boolean(autoMode?.enabled && autoMode?.state === 'ACTIVE')
                    : isDestNavigating || !destinationAuto?.route?.waypoints?.length)
                }
                onClick={handleStartAutomation}
                className="px-4 py-2 rounded-lg bg-fiery-teal hover:bg-fiery-teal-600 text-white font-bold uppercase tracking-wider flex items-center gap-1.5 transition shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start</span>
              </button>

              <button
                type="button"
                disabled={
                  isAutoSending ||
                  isDestSending ||
                  (autonomousModeTab === 'free' ? !isFreeEnabled : !isDestNavigating)
                }
                onClick={handlePauseAutomation}
                className="px-4 py-2 rounded-lg bg-fiery-amber-50 hover:bg-fiery-amber-100 text-fiery-rust-700 border border-fiery-amber-300 font-bold uppercase tracking-wider flex items-center gap-1.5 transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </button>

              <button
                type="button"
                disabled={isAutoSending || isDestSending || !currentAutomationEnabled}
                onClick={handleStopAutomation}
                className="px-4 py-2 rounded-lg bg-fiery-crimson-50 hover:bg-fiery-crimson-100 text-fiery-crimson border border-fiery-crimson-300 font-bold uppercase tracking-wider flex items-center gap-1.5 transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </button>
            </div>
          </div>

          {/* 4-Card Status Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[10px] text-slate-500 uppercase block">
                AUTONOMOUS NAV STATUS
              </span>
              <span className="text-sm font-bold text-slate-800 uppercase block">
                {currentNavStatus}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[10px] text-slate-500 uppercase block">
                MOVEMENT AUTHORITY
              </span>
              <div className="flex items-center gap-1.5 font-bold text-sm">
                <ShieldCheck
                  className={`w-4 h-4 ${
                    currentAuthority ? 'text-emerald-600' : 'text-fiery-amber-600'
                  }`}
                />
                <span className={currentAuthority ? 'text-emerald-700' : 'text-fiery-rust-700'}>
                  {currentAuthority ? 'GRANTED' : 'BLOCKED'}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[10px] text-slate-500 uppercase block">
                SAFETY STATE
              </span>
              <div className="flex items-center gap-1.5 font-bold text-sm">
                {currentSafetyState === 'SAFE' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <XCircle className="w-4 h-4 text-fiery-crimson" />
                )}
                <span className={currentSafetyState === 'SAFE' ? 'text-emerald-700' : 'text-fiery-crimson'}>
                  {currentSafetyState}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[10px] text-slate-500 uppercase block">
                ACTIVE COMMAND
              </span>
              <span className="text-sm font-bold text-fiery-teal uppercase block">
                {currentCommand}
              </span>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl border font-mono text-xs flex items-center justify-between gap-2 ${
                feedback.success
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-fiery-crimson-50 border-fiery-crimson-200 text-fiery-crimson-800'
              }`}
            >
              <span>{feedback.msg}</span>
              <span className="text-[10px] text-slate-400 shrink-0">{feedback.time}</span>
            </div>
          )}
        </div>
      </Card>

      {/* Main Content Grid: Left/Main = Active Mode & Map, Right = Sensors, IMU, Vision, Warnings */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT / MAIN COLUMN (7 cols): Free Auto OR Destination Auto + Map */}
        <div className="xl:col-span-7 space-y-6">
          {autonomousModeTab === 'free' ? (
            <Card
              title="Free Auto Mode"
              subtitle="Autonomous Perception & Reactive Corridor Navigation (Simulated)"
              action={
                <Badge variant={autoMode?.simulated === false ? 'green' : 'amber'} className="text-[10px]">
                  {autoMode ? (autoMode.simulated === false ? 'LIVE' : 'SIMULATED') : 'UNAVAILABLE'}
                </Badge>
              }
            >
              <div className="space-y-4 font-mono text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <span className="text-[10px] text-slate-500 uppercase block">AI DETECTION</span>
                    <div className="flex items-center gap-1.5 font-bold">
                      <Radio
                        className={`w-3.5 h-3.5 ${
                          autoMode?.ai_detection ? 'text-emerald-600 animate-pulse' : 'text-slate-400'
                        }`}
                      />
                      <span className={autoMode?.ai_detection ? 'text-emerald-700' : 'text-slate-600'}>
                        {autoMode ? (autoMode.ai_detection ? 'ON' : 'OFF') : 'UNAVAILABLE'}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <span className="text-[10px] text-slate-500 uppercase block">AUTO NAVIGATION</span>
                    <div className="flex items-center gap-1.5 font-bold">
                      <Navigation
                        className={`w-3.5 h-3.5 ${
                          autoMode?.auto_navigation ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      />
                      <span className={autoMode?.auto_navigation ? 'text-emerald-700' : 'text-slate-600'}>
                        {autoMode ? (autoMode.auto_navigation ? 'ON' : 'OFF') : 'UNAVAILABLE'}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <span className="text-[10px] text-slate-500 uppercase block">AUTHORITY</span>
                    <span className={`font-bold block ${autoMode?.movement_authority ? 'text-emerald-700' : 'text-fiery-rust-700'}`}>
                      {autoMode ? (autoMode.movement_authority ? 'GRANTED' : 'BLOCKED') : 'UNAVAILABLE'}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <span className="text-[10px] text-slate-500 uppercase block">SAFETY</span>
                    <span className={`font-bold block ${autoMode?.safety_state === 'SAFE' ? 'text-emerald-700' : 'text-fiery-crimson'}`}>
                      {autoMode?.safety_state ?? 'UNAVAILABLE'}
                    </span>
                  </div>
                </div>

                {/* Free Auto Simulation Scenarios */}
                <div className="pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] text-slate-500 font-semibold uppercase tracking-wider">
                      TEST SIMULATION SCENARIO (SIMULATED):
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Active: <strong className="text-fiery-teal uppercase">{autoMode?.scenario ?? 'UNAVAILABLE'}</strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: 'nominal', label: '1. Clear (Forward)' },
                      { key: 'obstacle_front', label: '2. Front Obstacle (Stop)' },
                      { key: 'obstacle_left', label: '3. Obstacle Left (Right)' },
                      { key: 'obstacle_right', label: '4. Obstacle Right (Left)' },
                      { key: 'person_center', label: '5. Person in Path (Stop)' },
                      { key: 'stairs_ahead', label: '6. Stairs Ahead (Stop)' },
                      { key: 'sensor_failure', label: '7. Sensor Failure (Rule 9)' },
                    ].map((scen) => (
                      <button
                        key={scen.key}
                        type="button"
                        onClick={() => handleSelectFreeScenario(scen.key)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] transition border ${
                          autoMode?.scenario === scen.key
                            ? 'bg-fiery-teal-50 text-fiery-teal-800 border-fiery-teal font-bold'
                            : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                        }`}
                      >
                        {scen.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
          ) : (
            <Card
              title="Destination Auto Mode"
              subtitle="2D Waypoint Navigation &amp; Route Planning"
              action={
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={gpsHardwareActive ? 'green' : 'amber'} className="text-[10px]">
                    {gpsHardwareActive ? 'LIVE NEO-6M GPS' : 'SIMULATED GPS'}
                  </Badge>
                  <Badge
                    variant={
                      destinationAuto?.state === 'BLOCKED' || isEmergency
                        ? 'red'
                        : destinationAuto?.state === 'ARRIVED' || destinationAuto?.state === 'NAVIGATING'
                          ? 'green'
                          : destinationAuto?.state === 'OBSTACLE_AVOIDANCE' || destinationAuto?.state === 'STOPPED'
                            ? 'amber'
                            : 'teal'
                    }
                    className="text-[10px]"
                  >
                    {destinationAuto?.state ?? 'UNAVAILABLE'}
                  </Badge>
                </div>
              }
            >
              <div className="space-y-4">
                {destinationAuto?.state === 'ARRIVED' && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 font-mono text-xs flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                      <span>
                        <strong>DESTINATION REACHED:</strong> Arrived at{' '}
                        {destinationAuto.destination?.name || 'Target'}.
                      </span>
                    </div>
                    <Badge variant="green" className="text-[10px]">ARRIVED</Badge>
                  </div>
                )}

                {/* Route & Target Controls */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center gap-2 font-mono text-xs text-slate-700 flex-wrap">
                    <MapPin className="w-4 h-4 text-fiery-teal flex-shrink-0" />
                    <span className="font-semibold text-slate-500 uppercase">Target:</span>
                    {destinationAuto?.destination?.position && destPos ? (
                      <span className="font-bold text-fiery-teal-800 bg-white px-2.5 py-1 rounded border border-slate-300 shadow-2xs">
                        Lat: {destPos.latitude.toFixed(6)}, Lon: {destPos.longitude.toFixed(6)}
                      </span>
                    ) : (
                      <span className="italic text-slate-400">
                        None selected (click map below within 1.5 km)
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handlePlanRoute}
                      disabled={
                        !destinationAuto?.destination?.position ||
                        destinationAuto?.state === 'NAVIGATING' ||
                        isEmergency ||
                        isDestSending
                      }
                      className="px-3 py-1.5 rounded-lg bg-white border border-fiery-teal/50 text-fiery-teal-700 hover:bg-fiery-teal-50 font-mono font-bold text-xs uppercase tracking-wider transition flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <RouteIcon className="w-3.5 h-3.5" />
                      <span>PLAN ROUTE</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearDestination}
                      disabled={
                        !destinationAuto?.destination?.position &&
                        !selectedGeo &&
                        destinationAuto?.state === 'IDLE'
                      }
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 hover:bg-slate-100 font-mono font-bold text-xs uppercase tracking-wider transition disabled:opacity-40"
                    >
                      CLEAR
                    </button>
                  </div>
                </div>

                {/* Destination Test Scenarios */}
                <div className="pt-2 border-t border-slate-100 font-mono">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] text-slate-500 font-semibold uppercase tracking-wider">
                      TEST DESTINATION SCENARIOS (SIMULATED):
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Active: <strong className="text-fiery-teal uppercase">{destinationAuto?.active_scenario ?? 'UNAVAILABLE'}</strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: 'destination_nominal', label: '1. Nominal' },
                      { key: 'destination_obstacle_front', label: '2. Front Obstacle' },
                      { key: 'destination_obstacle_left', label: '3. Left Obstacle' },
                      { key: 'destination_obstacle_right', label: '4. Right Obstacle' },
                      { key: 'destination_person_center', label: '5. Person' },
                      { key: 'destination_stairs_ahead', label: '6. Stairs' },
                      { key: 'destination_sensor_failure', label: '7. Sensor Fault' },
                      { key: 'destination_arrival', label: '8. Arrival' },
                    ].map((scen) => (
                      <button
                        key={scen.key}
                        type="button"
                        onClick={() => handleSelectDestScenario(scen.key)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] transition border ${
                          destinationAuto?.active_scenario === scen.key
                            ? 'bg-fiery-teal-50 text-fiery-teal-800 border-fiery-teal font-bold'
                            : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
                        }`}
                      >
                        {scen.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* GPS Location, Destination & Navigation Map Card (always visible on Full Automation) */}
          <Card
            title="GPS Location, Destination &amp; Navigation Map"
            subtitle={
              gpsHardwareActive
                ? 'Live NEO-6M GPS Positioning'
                : 'Simulated GPS Coordinates & 1.5 km Geofenced Route Map'
            }
            action={
              <Badge variant={gpsHardwareActive ? 'green' : 'amber'} className="text-[10px]">
                {gpsHardwareActive ? 'LIVE GPS' : hasSimPosition ? 'SIMULATED GPS' : 'UNAVAILABLE'}
              </Badge>
            }
          >
            <div className="space-y-4">
              {/* GPS & Route Telemetry Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-500 uppercase">
                    <span>GPS LOCATION</span>
                    <span className="text-fiery-rust font-bold">
                      {gpsHardwareActive ? 'LIVE' : hasSimPosition ? 'SIMULATED' : 'N/A'}
                    </span>
                  </div>
                  {robotPos ? (
                    <>
                      <div className="font-bold text-slate-800">Lat: {robotPos.latitude.toFixed(6)}</div>
                      <div className="font-bold text-slate-800">Lon: {robotPos.longitude.toFixed(6)}</div>
                      <div className="text-[10px] text-slate-500">
                        Heading: {robotPos.heading.toFixed(0)}°
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-400 font-bold py-1">UNAVAILABLE</div>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-500 uppercase">
                    <span>DESTINATION</span>
                    <span className="text-fiery-teal font-bold">MAX 1.5 km</span>
                  </div>
                  {destPos ? (
                    <>
                      <div className="font-bold text-fiery-teal-800">Lat: {destPos.latitude.toFixed(6)}</div>
                      <div className="font-bold text-fiery-teal-800">Lon: {destPos.longitude.toFixed(6)}</div>
                      <div className="text-[10px] text-slate-500">
                        Local: X {destinationAuto?.destination?.position.x.toFixed(1)}m, Y{' '}
                        {destinationAuto?.destination?.position.y.toFixed(1)}m
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-400 italic py-1">No destination set</div>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-500 uppercase">
                    <span>ROUTE PROGRESS</span>
                    <RouteIcon className="w-3.5 h-3.5 text-slate-400" />
                  </div>
                  <div className="font-bold text-slate-800 text-sm">
                    {destinationAuto?.destination?.position
                      ? formatDistance(
                          computeMetricDistance(
                            destinationAuto.current_position ?? { x: 0, y: 0 },
                            destinationAuto.destination.position
                          )
                        )
                      : '—'}
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-fiery-teal h-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(0, destinationAuto?.route_progress ?? 0))}%`,
                      }}
                    />
                  </div>
                  <div className="text-[10px] text-slate-500 flex justify-between">
                    <span>
                      WP:{' '}
                      {destinationAuto?.total_waypoints
                        ? `${(destinationAuto.current_waypoint_index ?? 0) + 1}/${destinationAuto.total_waypoints}`
                        : '0/0'}
                    </span>
                    <span className="font-bold text-slate-700">
                      {(destinationAuto?.route_progress ?? 0).toFixed(0)}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Interactive OpenStreetMap Navigation Map */}
              <DestinationMap
                currentPosition={destinationAuto?.current_position ?? { x: 0, y: 0 }}
                heading={destinationAuto?.heading ?? 0}
                destination={
                  destinationAuto?.destination?.position
                    ? {
                        x: destinationAuto.destination.position.x,
                        y: destinationAuto.destination.position.y,
                        name: destinationAuto.destination.name,
                      }
                    : null
                }
                destinationGeo={selectedGeo}
                route={destinationAuto?.route ?? null}
                currentWaypointIndex={destinationAuto?.current_waypoint_index ?? 0}
                activeScenario={destinationAuto?.active_scenario}
                disabled={isEmergency || isDestSending}
                onSelectCoordinates={handleSelectMapCoordinates}
                onOutOfBoundsClick={handleOutOfBoundsClick}
                onClearDestination={handleClearDestination}
              />
            </div>
          </Card>
        </div>

        {/* RIGHT COLUMN (5 cols): Obstacle Warnings, 4x HC-SR04, BNO055 IMU, Live AI Vision */}
        <div className="xl:col-span-5 space-y-6">
          {/* Obstacle Warnings Panel */}
          <Card
            title="Obstacle &amp; Safety Warnings"
            subtitle="Real-time fusion of HC-SR04, AI Vision &amp; IMU limits"
            action={
              <Badge
                variant={hasCriticalWarning ? 'red' : hasCautionWarning ? 'amber' : 'green'}
                pulse={hasCriticalWarning}
                className="text-[10px]"
              >
                {hasCriticalWarning
                  ? 'HAZARD ALERT'
                  : hasCautionWarning
                    ? 'CAUTION'
                    : 'CLEAR'}
              </Badge>
            }
          >
            <div className="space-y-2.5 font-mono text-xs">
              {criticalSensors.length > 0 && (
                <div className="p-3 rounded-lg bg-fiery-crimson-50 border border-fiery-crimson-300 text-fiery-crimson-800 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-fiery-crimson shrink-0 mt-0.5" />
                  <div>
                    <strong className="block uppercase">CRITICAL PROXIMITY (&lt; 30 cm)</strong>
                    <span>
                      {criticalSensors
                        .map((s) => `${s.label}: ${s.distanceCm?.toFixed(1)} cm (${s.sourceType})`)
                        .join(' • ')}
                    </span>
                  </div>
                </div>
              )}

              {cautionSensors.length > 0 && (
                <div className="p-3 rounded-lg bg-fiery-amber-50 border border-fiery-amber-300 text-fiery-rust-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-fiery-rust shrink-0 mt-0.5" />
                  <div>
                    <strong className="block uppercase">CAUTION ZONE (30 – 65 cm)</strong>
                    <span>
                      {cautionSensors
                        .map((s) => `${s.label}: ${s.distanceCm?.toFixed(1)} cm (${s.sourceType})`)
                        .join(' • ')}
                    </span>
                  </div>
                </div>
              )}

              {unavailableSensors.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-fiery-rust-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-fiery-amber shrink-0 mt-0.5" />
                  <div>
                    <strong className="block uppercase">RULE 9: SENSOR DATA UNAVAILABLE</strong>
                    <span className="text-slate-700">
                      {unavailableSensors.map((s) => s.label).join(', ')} unavailable — path is never assumed clear.
                    </span>
                  </div>
                </div>
              )}

              {hazardDetections.length > 0 && (
                <div className="p-3 rounded-lg bg-fiery-crimson-50 border border-fiery-crimson-200 text-fiery-crimson-800 flex items-start gap-2">
                  <Eye className="w-4 h-4 text-fiery-crimson shrink-0 mt-0.5" />
                  <div>
                    <strong className="block uppercase">
                      AI VISION HAZARDS ({isLiveCamera ? 'LIVE' : 'SIMULATED'})
                    </strong>
                    <span>
                      {hazardDetections
                        .map((d) => `${d.class.toUpperCase()} (${(d.confidence * 100).toFixed(0)}%)`)
                        .join(', ')}
                    </span>
                  </div>
                </div>
              )}

              {isTiltSafe === false && (
                <div className="p-3 rounded-lg bg-fiery-crimson-50 border border-fiery-crimson-300 text-fiery-crimson-800 flex items-start gap-2">
                  <Compass className="w-4 h-4 text-fiery-crimson shrink-0 mt-0.5" />
                  <span>
                    <strong>UNSAFE IMU TILT:</strong> Roll/Pitch exceeded ±20.0° limit.
                  </span>
                </div>
              )}

              {!hasCriticalWarning && !hasCautionWarning && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>No active obstacle warnings detected across available sensors.</span>
                </div>
              )}
            </div>
          </Card>

          {/* Four HC-SR04 Ultrasonic Sensor Readings */}
          <Card
            title="HC-SR04 Ultrasonic Array"
            subtitle="Front, Rear, Left &amp; Right Proximity Sensors"
            action={
              <Badge
                variant={
                  ultraState === 'LIVE'
                    ? 'green'
                    : ultraState === 'OFFLINE' || ultraState === 'UNAVAILABLE'
                      ? 'red'
                      : 'amber'
                }
                className="text-[10px]"
              >
                {ultraStatusLabel}
              </Badge>
            }
          >
            <div className="grid grid-cols-2 gap-3 font-mono text-xs">
              {sensorReadings.map((sensor) => {
                const isDanger =
                  sensor.valid && sensor.distanceCm !== null && sensor.distanceCm < 30;
                const isCaution =
                  sensor.valid &&
                  sensor.distanceCm !== null &&
                  sensor.distanceCm >= 30 &&
                  sensor.distanceCm < 65;

                return (
                  <div
                    key={sensor.key}
                    className={`p-3 rounded-xl border space-y-1.5 ${
                      isDanger
                        ? 'bg-red-50/70 border-red-300'
                        : isCaution
                          ? 'bg-amber-50 border-amber-300'
                          : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] text-slate-500 uppercase font-semibold">
                        {sensor.label}
                      </span>
                      <span
                        className={`text-[9px] px-1.5 py-0.5 rounded uppercase font-bold ${
                          sensor.sourceType === 'LIVE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : sensor.sourceType === 'SIMULATED'
                              ? 'bg-fiery-amber-100 text-fiery-rust-800'
                              : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {sensor.sourceType}
                      </span>
                    </div>
                    <div
                      className={`text-base font-bold ${
                        !sensor.valid
                          ? 'text-fiery-crimson'
                          : isDanger
                            ? 'text-fiery-crimson'
                            : isCaution
                              ? 'text-fiery-rust'
                              : 'text-fiery-teal'
                      }`}
                    >
                      {sensor.valid && sensor.distanceCm !== null
                        ? `${sensor.distanceCm.toFixed(1)} cm`
                        : 'UNAVAILABLE'}
                    </div>
                    <div className="text-[10px] text-slate-500 uppercase">
                      Status: {sensor.rawStatus}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* BNO055 IMU Telemetry */}
          <Card
            title="BNO055 IMU Telemetry"
            subtitle="Roll, Pitch, Heading &amp; Tilt Envelope (±20.0°)"
            action={
              <Badge
                variant={!imuAvailable ? 'red' : imuSimulated ? 'amber' : 'green'}
                className="text-[10px]"
              >
                {!imuAvailable ? 'UNAVAILABLE' : imuSimulated ? 'SIMULATED' : 'LIVE'}
              </Badge>
            }
          >
            <div className="space-y-3 font-mono text-xs">
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 block">ROLL</span>
                  <span
                    className={`text-base font-bold ${
                      roll !== null && Math.abs(roll) > 20 ? 'text-fiery-crimson' : 'text-slate-800'
                    }`}
                  >
                    {roll !== null ? `${roll.toFixed(1)}°` : 'N/A'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 block">PITCH</span>
                  <span
                    className={`text-base font-bold ${
                      pitch !== null && Math.abs(pitch) > 20 ? 'text-fiery-crimson' : 'text-slate-800'
                    }`}
                  >
                    {pitch !== null ? `${pitch.toFixed(1)}°` : 'N/A'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 block">HEADING</span>
                  <span className="text-base font-bold text-slate-800">
                    {heading !== null ? `${heading.toFixed(1)}°` : 'N/A'}
                  </span>
                </div>
              </div>

              <div
                className={`p-2.5 rounded-lg border flex items-center justify-between ${
                  isTiltSafe === null
                    ? 'bg-slate-50 border-slate-200 text-slate-500'
                    : isTiltSafe
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-fiery-crimson-50 border-fiery-crimson-200 text-fiery-crimson-800'
                }`}
              >
                <span className="font-semibold flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" />
                  <span>
                    {isTiltSafe === null
                      ? 'IMU TELEMETRY UNAVAILABLE'
                      : isTiltSafe
                        ? 'ATTITUDE STABLE'
                        : 'UNSAFE TILT EXCEEDED'}
                  </span>
                </span>
                <span className="text-[10px]">Limit ±20°</span>
              </div>
            </div>
          </Card>

          {/* Live AI Vision & Detection Status */}
          <Card
            title="Live AI Vision &amp; Detection Status"
            subtitle="Camera Stream State, Detections &amp; Decision Output"
            action={
              <Badge
                variant={
                  cameraState === 'LIVE'
                    ? 'green'
                    : cameraState === 'OFFLINE'
                      ? 'red'
                      : 'amber'
                }
                className="text-[10px]"
              >
                {visionModeBadge}
              </Badge>
            }
          >
            <div className="space-y-3 font-mono text-xs">
              {isLiveCamera && visionFrame?.frame_b64 ? (
                <div className="relative aspect-video rounded-lg overflow-hidden border border-slate-300 bg-black">
                  <img
                    src={`data:${visionFrame.mime_type || 'image/jpeg'};base64,${visionFrame.frame_b64}`}
                    alt="Live AI Vision Stream"
                    className="w-full h-full object-contain"
                  />
                  {visionDetections.map((det, idx) => {
                    const [x1, y1, x2, y2] = det.bbox;
                    return (
                      <div
                        key={idx}
                        className="absolute border-2 border-fiery-amber bg-fiery-amber/15 pointer-events-none"
                        style={{
                          left: `${x1 * 100}%`,
                          top: `${y1 * 100}%`,
                          width: `${(x2 - x1) * 100}%`,
                          height: `${(y2 - y1) * 100}%`,
                        }}
                      >
                        <span className="absolute -top-5 left-0 px-1 py-0.2 bg-fiery-rust text-white text-[9px] font-bold uppercase whitespace-nowrap">
                          {det.class} {(det.confidence * 100).toFixed(0)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-3 text-slate-600">
                  <Camera className="w-5 h-5 text-slate-400 shrink-0" />
                  <div>
                    <span className="font-bold text-slate-800 block uppercase">
                      {cameraState === 'CONNECTING'
                        ? 'Pi Camera Connecting...'
                        : cameraState === 'OFFLINE'
                          ? 'Pi Camera Offline / Disconnected'
                          : 'Simulated Perception Active (No Live Camera)'}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {visionFrame?.reason ||
                        'Live Raspberry Pi CSI camera stream is not connected.'}
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 block">CAMERA / FPS</span>
                  <span className="font-bold text-slate-800">
                    {visionFps !== null ? `${visionFps.toFixed(1)} FPS (${cameraState})` : `${cameraState}`}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 block">DETECTIONS</span>
                  <span className="font-bold text-fiery-teal">
                    {cameraState === 'OFFLINE' || cameraState === 'CONNECTING'
                      ? 'UNAVAILABLE'
                      : `${visionDetections.length} (${isLiveCamera ? 'LIVE' : 'SIMULATED'})`}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-500 uppercase">AI DECISION</span>
                  <Badge
                    variant={
                      visionDecision?.command === 'STOP'
                        ? 'red'
                        : visionDecision?.command === 'FORWARD'
                          ? 'green'
                          : 'amber'
                    }
                    className="text-[10px]"
                  >
                    {visionDecision?.command ?? 'UNAVAILABLE'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  {visionDecision?.reason ?? 'No active vision decision available.'}
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};

