import React, { useEffect, useState } from 'react';
import { 
  AlertTriangle, 
  ArrowDown, 
  ArrowLeft, 
  ArrowRight, 
  ArrowUp, 
  Bot,
  CheckCircle2,
  Compass,
  Cpu,
  Flame, 
  Gamepad2, 
  Lock, 
  MapPin,
  Navigation,
  Play,
  PowerOff, 
  Radio,
  RotateCcw, 
  RotateCw, 
  Route as RouteIcon,
  ShieldAlert, 
  ShieldCheck,
  Sliders, 
  Square,
  XCircle 
} from 'lucide-react';
import {
  AutoModeStatus,
  DestinationAutoStatus,
  getDashboardModeInfo,
  RobotStatus,
  SimulatedDestination,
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
  SIMULATION_ORIGIN 
} from '../services/positionProvider';
import { 
  clearDestination,
  disableAutoMode, 
  disableDestinationAuto,
  enableAutoMode, 
  enableDestinationAuto,
  resetEmergencyStop, 
  sendCommand, 
  setAutoModeScenario, 
  setDestinationAutoScenario,
  setDestinationCoordinates,
  startDestinationNavigation,
  stopDestinationNavigation,
  triggerEmergencyStop 
} from '../services/api';

interface ManualControlPageProps {
  status: RobotStatus | null;
  autoMode: AutoModeStatus | null;
  destinationAuto: DestinationAutoStatus | null;
  onRefreshStatus: () => void;
  onRefreshAutoMode: () => void;
  onRefreshDestinationAuto: () => void;
}

export const ManualControlPage: React.FC<ManualControlPageProps> = ({
  status,
  autoMode,
  destinationAuto,
  onRefreshStatus,
  onRefreshAutoMode,
  onRefreshDestinationAuto,
}) => {
  const [speed, setSpeed] = useState<number>(1.0);
  const [duration, setDuration] = useState<number>(1.0);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [lastAck, setLastAck] = useState<{ success: boolean; msg: string; time: string } | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isAutoSending, setIsAutoSending] = useState(false);
  const [isDestSending, setIsDestSending] = useState(false);

  // Autonomous Navigation Mode Tab Switcher: 'free' vs 'destination'
  const [autonomousModeTab, setAutonomousModeTab] = useState<'free' | 'destination'>('free');

  // Hardware mode lock confirmation dialog state
  const [showHardwareWarning, setShowHardwareWarning] = useState(false);

  const { hardwareActive, emergencyStop: isEmergency, controlBadge } = getDashboardModeInfo(status);
  const isFreeAutoActive = autoMode?.state === 'ACTIVE';
  const isDestNavigating = destinationAuto?.state === 'NAVIGATING' || destinationAuto?.state === 'OBSTACLE_AVOIDANCE';
  const isAnyAutoActive = isFreeAutoActive || isDestNavigating;

  // Exact selected geographic coordinate from Leaflet map click
  const [selectedGeo, setSelectedGeo] = useState<GeoCoordinate | null>(null);

  // Geographic coordinates for simulated robot and selected destination
  const robotPos = defaultPositionProvider.getCurrentPosition(
    destinationAuto?.current_position ?? { x: 0.0, y: 0.0 },
    destinationAuto?.heading ?? 0.0
  );
  const destPos = destinationAuto?.destination?.position
    ? (selectedGeo || defaultPositionProvider.simToGeo(
        destinationAuto.destination.position.x,
        destinationAuto.destination.position.y
      ))
    : null;

  const handleCommand = async (cmd: string) => {
    if (isSending) return;
    if (isAnyAutoActive && cmd !== 'stop') {
      const activeModeName = isFreeAutoActive ? 'Free Auto Mode' : 'Destination Auto Mode';
      setLastAck({
        success: false,
        msg: `${activeModeName} is ACTIVE with movement authority. Disable autonomous navigation before manual steering.`,
        time: new Date().toLocaleTimeString(),
      });
      return;
    }

    setIsSending(true);
    try {
      const res = await sendCommand(cmd, duration, speed);
      setLastAck({
        success: true,
        msg: res.message || `Command ${cmd.toUpperCase()} acknowledged`,
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message || 'Command rejected',
        time: new Date().toLocaleTimeString(),
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleToggleAutoMode = async () => {
    if (isAutoSending) return;
    setIsAutoSending(true);
    try {
      if (autoMode?.enabled) {
        const res = await disableAutoMode();
        setLastAck({
          success: true,
          msg: res.message || 'Free Auto Mode DISABLED: Locomotion halted.',
          time: new Date().toLocaleTimeString(),
        });
      } else {
        const res = await enableAutoMode();
        setLastAck({
          success: true,
          msg: res.message || 'Free Auto Mode ENABLED: Autonomous navigation active.',
          time: new Date().toLocaleTimeString(),
        });
      }
      onRefreshStatus();
      onRefreshAutoMode();
      onRefreshDestinationAuto();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message || 'Failed to toggle Auto Mode',
        time: new Date().toLocaleTimeString(),
      });
    } finally {
      setIsAutoSending(false);
    }
  };

  const handleSelectScenario = async (scenKey: string) => {
    try {
      await setAutoModeScenario(scenKey);
      setLastAck({
        success: true,
        msg: `Applied Free Auto test scenario: ${scenKey}`,
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
      onRefreshAutoMode();
      onRefreshDestinationAuto();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message || `Failed to apply scenario ${scenKey}`,
        time: new Date().toLocaleTimeString(),
      });
    }
  };

  // Destination Auto Handlers
  const handleSelectMapCoordinates = async (x: number, y: number, geo?: GeoCoordinate) => {
    if (isEmergency || isDestSending) return;
    setIsDestSending(true);
    try {
      const geoText = geo ? ` [Lat: ${geo.latitude.toFixed(6)}, Lon: ${geo.longitude.toFixed(6)}]` : '';
      const res = await setDestinationCoordinates(x, y, undefined, false);
      if (geo) {
        setSelectedGeo(geo);
      }
      setLastAck({
        success: true,
        msg: res.message || `Selected target at X: ${x.toFixed(1)}m, Y: ${y.toFixed(1)}m${geoText}. Click [ PLAN ROUTE ] to proceed.`,
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
      onRefreshDestinationAuto();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message || `Failed to set destination coordinates (${x}, ${y})`,
        time: new Date().toLocaleTimeString(),
      });
    } finally {
      setIsDestSending(false);
    }
  };

  const handleOutOfBoundsClick = (x: number, y: number) => {
    const dist = Math.hypot(x, y);
    const distStr = dist >= 1000 ? `${(dist / 1000).toFixed(2)} km` : `${dist.toFixed(1)} m`;
    setLastAck({
      success: false,
      msg: `Destination is outside the 1.5 km simulation radius (distance: ${distStr} > 1.5 km; X: ${x.toFixed(1)}m, Y: ${y.toFixed(1)}m). Click within the highlighted 1.5 km simulation radius.`,
      time: new Date().toLocaleTimeString(),
    });
  };

  const handlePlanRoute = async () => {
    if (isEmergency || isDestSending) return;
    const destPos = destinationAuto?.destination?.position;
    if (!destPos) {
      setLastAck({
        success: false,
        msg: 'No destination selected. Click anywhere on the map to set target coordinates.',
        time: new Date().toLocaleTimeString(),
      });
      return;
    }
    setIsDestSending(true);
    try {
      const res = await setDestinationCoordinates(
        destPos.x,
        destPos.y,
        destinationAuto?.destination?.name,
        true
      );
      setLastAck({
        success: true,
        msg: res.message || 'Route planned successfully. Click [ START NAVIGATION ] to proceed.',
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
      onRefreshDestinationAuto();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message || 'Failed to plan route.',
        time: new Date().toLocaleTimeString(),
      });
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
      setLastAck({
        success: true,
        msg: res.message || 'Destination cleared. State reset to IDLE.',
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
      onRefreshDestinationAuto();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message || 'Failed to clear destination',
        time: new Date().toLocaleTimeString(),
      });
    } finally {
      setIsDestSending(false);
    }
  };

  const handleStartDestNav = async () => {
    if (isDestSending) return;
    setIsDestSending(true);
    try {
      const res = await startDestinationNavigation();
      setLastAck({
        success: true,
        msg: res.message || 'Destination navigation started.',
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
      onRefreshAutoMode();
      onRefreshDestinationAuto();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message || 'Failed to start destination navigation',
        time: new Date().toLocaleTimeString(),
      });
    } finally {
      setIsDestSending(false);
    }
  };

  const handleStopDestNav = async () => {
    if (isDestSending) return;
    setIsDestSending(true);
    try {
      const res = await stopDestinationNavigation();
      setLastAck({
        success: true,
        msg: res.message || 'Destination navigation stopped.',
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
      onRefreshDestinationAuto();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message || 'Failed to stop destination navigation',
        time: new Date().toLocaleTimeString(),
      });
    } finally {
      setIsDestSending(false);
    }
  };

  const handleSelectDestScenario = async (scenKey: string) => {
    try {
      const res = await setDestinationAutoScenario(scenKey);
      setLastAck({
        success: true,
        msg: res.message || `Applied destination scenario: ${scenKey}`,
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
      onRefreshAutoMode();
      onRefreshDestinationAuto();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message || `Failed to set destination scenario ${scenKey}`,
        time: new Date().toLocaleTimeString(),
      });
    }
  };

  const handleEStop = async () => {
    try {
      const res = await triggerEmergencyStop();
      setLastAck({
        success: true,
        msg: res.message,
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
      onRefreshAutoMode();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message,
        time: new Date().toLocaleTimeString(),
      });
    }
  };

  const handleResetEStop = async () => {
    try {
      const res = await resetEmergencyStop();
      setLastAck({
        success: true,
        msg: res.message,
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
      onRefreshAutoMode();
    } catch (err: any) {
      setLastAck({
        success: false,
        msg: err.message,
        time: new Date().toLocaleTimeString(),
      });
    }
  };

  // Keyboard navigation with release-to-stop policy
  useEffect(() => {
    const keyMap: Record<string, string> = {
      ArrowUp: 'forward',
      KeyW: 'forward',
      ArrowDown: 'backward',
      KeyS: 'backward',
      ArrowLeft: 'left',
      KeyA: 'left',
      ArrowRight: 'right',
      KeyD: 'right',
      Space: 'stop',
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Prevent repeated keydown triggers while key is held down
      if (e.repeat) return;
      if (e.code === 'Escape') {
        handleEStop();
        return;
      }

      const targetCmd = keyMap[e.code];
      if (targetCmd) {
        e.preventDefault();
        setActiveKey(targetCmd);
        handleCommand(targetCmd);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const targetCmd = keyMap[e.code];
      if (targetCmd && targetCmd !== 'stop') {
        e.preventDefault();
        setActiveKey(null);
        // Release-to-stop safety policy
        handleCommand('stop');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [duration, speed, isEmergency]);

  return (
    <div className="space-y-6">
      <SimulatedBanner status={status} />

      {/* Emergency Alert Banner if Active */}
      {isEmergency && (
        <div className="p-4 rounded-xl bg-fiery-crimson-50 border-2 border-fiery-crimson text-fiery-crimson-800 flex items-center justify-between shadow-xs animate-pulse">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-6 h-6 text-fiery-crimson" />
            <div>
              <h4 className="font-mono font-bold text-sm tracking-wider uppercase text-fiery-crimson-900">
                EMERGENCY STOP ENGAGED
              </h4>
              <p className="text-xs text-fiery-crimson-700 font-mono">
                All locomotion commands are strictly locked out. Reset E-Stop to resume simulation.
              </p>
            </div>
          </div>
          <button
            onClick={handleResetEStop}
            className="px-4 py-2 rounded-lg bg-fiery-crimson text-white font-mono font-bold text-xs uppercase tracking-wider hover:bg-fiery-crimson-600 transition shadow"
          >
            RESET E-STOP
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Auto Mode & Directional Pad */}
        <div className="lg:col-span-2 space-y-6">
          {/* AUTONOMOUS NAVIGATION MODE SWITCHER */}
          <div className="flex items-center justify-between p-1.5 bg-slate-100 rounded-2xl border border-slate-200">
            <button
              onClick={() => setAutonomousModeTab('free')}
              className={`flex-1 py-2 px-3 rounded-xl font-mono font-bold text-xs uppercase tracking-wider transition flex items-center justify-center gap-2 ${
                autonomousModeTab === 'free'
                  ? 'bg-white text-fiery-teal-700 shadow-xs border border-slate-200/80'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Bot className="w-4 h-4" />
              <span>FREE AUTO</span>
            </button>
            <button
              onClick={() => setAutonomousModeTab('destination')}
              className={`flex-1 py-2 px-3 rounded-xl font-mono font-bold text-xs uppercase tracking-wider transition flex items-center justify-center gap-2 ${
                autonomousModeTab === 'destination'
                  ? 'bg-white text-fiery-teal-700 shadow-xs border border-slate-200/80'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Navigation className="w-4 h-4" />
              <span>DESTINATION AUTO</span>
            </button>
          </div>

          {/* TAB 1: FREE AUTO MODE PANEL (PRESERVED UNCHANGED) */}
          {autonomousModeTab === 'free' && (
            <Card
              title="FREE AUTO MODE"
              subtitle="Autonomous Perception & Reactive Navigation (Simulation)"
              action={
                autoMode?.state === 'BLOCKED' || isEmergency ? (
                  <Badge variant="red" pulse>BLOCKED BY EMERGENCY STOP</Badge>
                ) : autoMode?.state === 'ACTIVE' ? (
                  <Badge variant="green" pulse>ACTIVE</Badge>
                ) : autoMode?.state === 'STOPPED' ? (
                  <Badge variant="amber">STOPPED</Badge>
                ) : autoMode?.state === 'READY' ? (
                  <Badge variant="teal">READY</Badge>
                ) : (
                  <Badge variant="slate">DISABLED</Badge>
                )
              }
            >
              <div className="space-y-4">
                {/* Primary Controls & Command Readout */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    {autoMode?.enabled ? (
                      <button
                        onClick={handleToggleAutoMode}
                        disabled={isAutoSending}
                        className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-fiery-crimson text-white font-mono font-bold text-xs uppercase tracking-wider hover:bg-fiery-crimson-600 transition shadow flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
                      >
                        <Square className="w-4 h-4 fill-current" />
                        <span>DISABLE AUTO MODE</span>
                      </button>
                    ) : (
                      <button
                        onClick={handleToggleAutoMode}
                        disabled={isEmergency || isAutoSending}
                        className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-fiery-teal text-white font-mono font-bold text-xs uppercase tracking-wider hover:bg-fiery-teal-600 transition shadow flex items-center justify-center gap-2 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>ENABLE AUTO MODE</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 font-mono text-xs text-slate-600">
                    <span>AUTONOMOUS COMMAND:</span>
                    <span className="font-bold text-xs px-2.5 py-1 rounded bg-white border border-slate-300 text-slate-800 uppercase shadow-2xs">
                      {autoMode?.current_command ?? 'STOP'}
                    </span>
                  </div>
                </div>

                {/* Status Indicators Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
                  {/* AI Detection */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">AI DETECTION</div>
                    <div className="flex items-center gap-1.5 font-bold">
                      <Radio className={`w-3.5 h-3.5 ${autoMode?.ai_detection ? 'text-emerald-600 animate-pulse' : 'text-slate-400'}`} />
                      <span className={autoMode?.ai_detection ? 'text-emerald-700' : 'text-slate-600'}>
                        {autoMode?.ai_detection ? 'ON' : 'OFF'}
                      </span>
                    </div>
                  </div>

                  {/* Auto Navigation */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">AUTO NAVIGATION</div>
                    <div className="flex items-center gap-1.5 font-bold">
                      <Navigation className={`w-3.5 h-3.5 ${autoMode?.auto_navigation ? 'text-emerald-600' : 'text-slate-400'}`} />
                      <span className={autoMode?.auto_navigation ? 'text-emerald-700' : 'text-slate-600'}>
                        {autoMode?.auto_navigation ? 'ON' : 'OFF'}
                      </span>
                    </div>
                  </div>

                  {/* Movement Authority */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">MOVEMENT AUTHORITY</div>
                    <div className="flex items-center gap-1.5 font-bold">
                      <ShieldCheck className={`w-3.5 h-3.5 ${autoMode?.movement_authority ? 'text-emerald-600' : 'text-fiery-amber-600'}`} />
                      <span className={autoMode?.movement_authority ? 'text-emerald-700' : 'text-fiery-rust-700'}>
                        {autoMode?.movement_authority ? 'GRANTED' : 'BLOCKED'}
                      </span>
                    </div>
                  </div>

                  {/* Safety State */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">SAFETY STATE</div>
                    <div className="flex items-center gap-1.5 font-bold">
                      {autoMode?.safety_state === 'SAFE' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-fiery-crimson" />
                      )}
                      <span className={autoMode?.safety_state === 'SAFE' ? 'text-emerald-700' : 'text-fiery-crimson-700'}>
                        {autoMode?.safety_state ?? 'SAFE'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Simulation Scenario Quick Trigger */}
                <div className="pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono text-slate-500 font-semibold uppercase tracking-wider">
                      TEST SIMULATION SCENARIO:
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      Active: <strong className="text-fiery-teal uppercase">{autoMode?.scenario ?? 'nominal'}</strong>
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
                        onClick={() => handleSelectScenario(scen.key)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition border ${
                          autoMode?.scenario === scen.key
                            ? 'bg-fiery-teal-50 text-fiery-teal-800 border-fiery-teal font-bold shadow-2xs'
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

          {/* TAB 2: DESTINATION AUTO MODE PANEL */}
          {autonomousModeTab === 'destination' && (
            <Card
              title="DESTINATION AUTO"
              subtitle="Simulated 2D Waypoint Navigation & Route Planning"
              action={
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="teal" className="text-[10px]">
                    SIMULATION RANGE: 1.5 KM RADIUS
                  </Badge>
                  {destinationAuto?.state === 'BLOCKED' || isEmergency ? (
                    <Badge variant="red" pulse>BLOCKED BY EMERGENCY STOP</Badge>
                  ) : destinationAuto?.state === 'ARRIVED' ? (
                    <Badge variant="green">DESTINATION REACHED</Badge>
                  ) : destinationAuto?.state === 'OBSTACLE_AVOIDANCE' ? (
                    <Badge variant="amber" pulse>OBSTACLE AVOIDANCE</Badge>
                  ) : destinationAuto?.state === 'NAVIGATING' ? (
                    <Badge variant="green" pulse>NAVIGATING</Badge>
                  ) : destinationAuto?.state === 'ROUTE_PLANNED' ? (
                    <Badge variant="teal">ROUTE PLANNED</Badge>
                  ) : destinationAuto?.state === 'DESTINATION_SELECTED' ? (
                    <Badge variant="cyan">DESTINATION SELECTED</Badge>
                  ) : destinationAuto?.state === 'STOPPED' ? (
                    <Badge variant="amber">STOPPED</Badge>
                  ) : (
                    <Badge variant="slate">IDLE</Badge>
                  )}
                </div>
              }
            >
              <div className="space-y-4">
                {/* Arrival Celebration Banner */}
                {destinationAuto?.state === 'ARRIVED' && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 font-mono text-xs flex items-center justify-between shadow-2xs">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                      <div>
                        <strong>DESTINATION REACHED:</strong> SpotMicro arrived safely at{' '}
                        {destinationAuto?.destination?.name || 'Target'}. Locomotion halted (STOP).
                      </div>
                    </div>
                    <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-emerald-200 text-emerald-800">
                      ARRIVED
                    </span>
                  </div>
                )}

                {/* 2D Interactive Navigation Map */}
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

                {/* Primary Destination Action & Control Buttons */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  {/* Selected Coordinates Readout */}
                  <div className="flex items-center gap-2 font-mono text-xs text-slate-700 flex-wrap">
                    <MapPin className="w-4 h-4 text-fiery-teal flex-shrink-0" />
                    <span className="font-semibold text-slate-500 uppercase">Target:</span>
                    {destinationAuto?.destination?.position && destPos ? (
                      <span className="font-bold text-fiery-teal-800 bg-white px-2.5 py-1 rounded border border-slate-300 shadow-2xs">
                        Lat: {destPos.latitude.toFixed(6)}, Lon: {destPos.longitude.toFixed(6)}{' '}
                        <span className="text-[10px] text-slate-500 font-normal">
                          (Local: X: {destinationAuto.destination.position.x.toFixed(1)}m, Y: {destinationAuto.destination.position.y.toFixed(1)}m)
                        </span>
                      </span>
                    ) : (
                      <span className="italic text-slate-400">
                        None selected (tap/click anywhere within 1.5 km radius to set target)
                      </span>
                    )}
                  </div>

                  {/* Actions: [ PLAN ROUTE ] [ START/STOP NAVIGATION ] [ CLEAR DESTINATION ] */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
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

                    {destinationAuto?.state === 'NAVIGATING' ||
                    destinationAuto?.state === 'OBSTACLE_AVOIDANCE' ? (
                      <button
                        onClick={handleStopDestNav}
                        disabled={isDestSending}
                        className="px-4 py-1.5 rounded-lg bg-fiery-crimson text-white font-mono font-bold text-xs uppercase tracking-wider hover:bg-fiery-crimson-600 transition shadow flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>STOP NAVIGATION</span>
                      </button>
                    ) : (
                      <button
                        onClick={handleStartDestNav}
                        disabled={
                          isEmergency ||
                          isDestSending ||
                          !destinationAuto?.route ||
                          destinationAuto?.route.waypoints.length === 0
                        }
                        className="px-4 py-1.5 rounded-lg bg-fiery-teal text-white font-mono font-bold text-xs uppercase tracking-wider hover:bg-fiery-teal-600 transition shadow flex items-center gap-1.5 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>START NAVIGATION</span>
                      </button>
                    )}

                    <button
                      onClick={handleClearDestination}
                      disabled={
                        !destinationAuto?.destination?.position &&
                        !selectedGeo &&
                        destinationAuto?.state === 'IDLE'
                      }
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 hover:bg-slate-100 hover:text-slate-800 font-mono font-bold text-xs uppercase tracking-wider transition disabled:opacity-40"
                    >
                      CLEAR DESTINATION
                    </button>
                  </div>
                </div>

                {/* Geographic & Simulation Coordinates Readout Grid (Section 12) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
                  {/* Current Position (Simulated GPS) */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center justify-between">
                      <span>CURRENT POSITION</span>
                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300">
                        SIMULATED GPS
                      </span>
                    </div>
                    <div className="font-bold text-slate-800 text-xs">
                      Lat: {robotPos.latitude.toFixed(6)}
                    </div>
                    <div className="font-bold text-slate-800 text-xs">
                      Lon: {robotPos.longitude.toFixed(6)}
                    </div>
                    <div className="text-[10px] text-slate-500 pt-0.5 border-t border-slate-100">
                      Local: X: {(destinationAuto?.current_position?.x ?? 0.0).toFixed(1)} m, Y: {(destinationAuto?.current_position?.y ?? 0.0).toFixed(1)} m
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Heading: {robotPos.heading.toFixed(0)}°
                    </div>
                  </div>

                  {/* Target Destination */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center justify-between">
                      <span>DESTINATION</span>
                      <span className="text-[9px] text-fiery-teal font-bold px-1 rounded bg-fiery-teal/10">
                        MAX 1.5 km
                      </span>
                    </div>
                    {destPos ? (
                      <>
                        <div className="font-bold text-fiery-teal-800 text-xs">
                          Lat: {destPos.latitude.toFixed(6)}
                        </div>
                        <div className="font-bold text-fiery-teal-800 text-xs">
                          Lon: {destPos.longitude.toFixed(6)}
                        </div>
                        <div className="text-[10px] text-slate-500 pt-0.5 border-t border-slate-100">
                          Local: X: {(destinationAuto?.destination?.position?.x ?? 0.0).toFixed(1)} m, Y: {(destinationAuto?.destination?.position?.y ?? 0.0).toFixed(1)} m
                        </div>
                      </>
                    ) : (
                      <div className="italic text-slate-400 text-xs py-2">
                        No target selected (click on map)
                      </div>
                    )}
                  </div>

                  {/* Distance Remaining & Route Progress */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center justify-between">
                      <span>DISTANCE REMAINING</span>
                      <RouteIcon className="w-3 h-3 text-slate-400" />
                    </div>
                    <div className="font-bold text-slate-800 text-sm">
                      {destinationAuto?.destination?.position
                        ? formatDistance(
                            computeMetricDistance(
                              destinationAuto.current_position ?? { x: 0, y: 0 },
                              destinationAuto.destination.position
                            )
                          )
                        : '0.0 m'}
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-fiery-teal h-full transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, destinationAuto?.route_progress ?? 0))}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-slate-500 flex justify-between">
                      <span>Route Progress:</span>
                      <span className="font-bold">{(destinationAuto?.route_progress ?? 0).toFixed(0)}%</span>
                    </div>
                  </div>

                  {/* Waypoint Sequence */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">CURRENT WAYPOINT</div>
                    <div className="font-bold text-slate-800 text-sm">
                      {destinationAuto?.total_waypoints && destinationAuto.total_waypoints > 0
                        ? `${(destinationAuto?.current_waypoint_index ?? 0) + 1} / ${destinationAuto?.total_waypoints}`
                        : '0 / 0'}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {destinationAuto?.current_waypoint
                        ? `Target (X: ${destinationAuto.current_waypoint.x}m, Y: ${destinationAuto.current_waypoint.y}m)`
                        : 'No route planned'}
                    </div>
                    {destinationAuto?.current_waypoint && (
                      <div className="text-[9px] text-fiery-teal truncate">
                        Lat: {defaultPositionProvider.simToGeo(destinationAuto.current_waypoint.x, destinationAuto.current_waypoint.y).latitude.toFixed(6)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Status Indicators Row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
                  {/* AI Detection */}
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">AI DETECTION</div>
                    <div className="flex items-center gap-1.5 font-bold">
                      <Radio
                        className={`w-3.5 h-3.5 ${
                          destinationAuto?.state === 'NAVIGATING' ||
                          destinationAuto?.state === 'OBSTACLE_AVOIDANCE'
                            ? 'text-emerald-600 animate-pulse'
                            : 'text-slate-400'
                        }`}
                      />
                      <span
                        className={
                          destinationAuto?.state === 'NAVIGATING' ||
                          destinationAuto?.state === 'OBSTACLE_AVOIDANCE'
                            ? 'text-emerald-700'
                            : 'text-slate-600'
                        }
                      >
                        {destinationAuto?.state === 'NAVIGATING' ||
                        destinationAuto?.state === 'OBSTACLE_AVOIDANCE'
                          ? 'ON'
                          : 'STANDBY'}
                      </span>
                    </div>
                  </div>

                  {/* Auto Navigation */}
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">AUTO NAVIGATION</div>
                    <div className="flex items-center gap-1.5 font-bold">
                      <Navigation
                        className={`w-3.5 h-3.5 ${
                          destinationAuto?.state === 'NAVIGATING' ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      />
                      <span
                        className={
                          destinationAuto?.state === 'NAVIGATING' ? 'text-emerald-700' : 'text-slate-600'
                        }
                      >
                        {destinationAuto?.state === 'NAVIGATING' ? 'ON' : 'OFF'}
                      </span>
                    </div>
                  </div>

                  {/* Movement Authority */}
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">MOVEMENT AUTHORITY</div>
                    <div className="flex items-center gap-1.5 font-bold">
                      <ShieldCheck
                        className={`w-3.5 h-3.5 ${
                          destinationAuto?.movement_authority ? 'text-emerald-600' : 'text-fiery-amber-600'
                        }`}
                      />
                      <span
                        className={
                          destinationAuto?.movement_authority ? 'text-emerald-700' : 'text-fiery-rust-700'
                        }
                      >
                        {destinationAuto?.movement_authority ? 'GRANTED' : 'BLOCKED'}
                      </span>
                    </div>
                  </div>

                  {/* Safety State */}
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">SAFETY STATE</div>
                    <div className="flex items-center gap-1.5 font-bold">
                      {destinationAuto?.safety_state === 'SAFE' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-fiery-crimson" />
                      )}
                      <span
                        className={
                          destinationAuto?.safety_state === 'SAFE'
                            ? 'text-emerald-700'
                            : 'text-fiery-crimson-700'
                        }
                      >
                        {destinationAuto?.safety_state ?? 'SAFE'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Readout Bar: Command & Perception Mode */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 font-mono text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-500 uppercase">COMMAND:</span>
                    <span className="font-bold text-xs px-2.5 py-0.5 rounded bg-white border border-slate-300 text-slate-800 uppercase shadow-2xs">
                      {destinationAuto?.current_command ?? 'STOP'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <span>PERCEPTION:</span>
                    <span className="font-semibold text-fiery-teal uppercase">SIMULATION (2D Grid)</span>
                  </div>
                </div>

                {/* Simulation Scenario Quick Trigger for Destination Auto */}
                <div className="pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono text-slate-500 font-semibold uppercase tracking-wider">
                      TEST DESTINATION SCENARIOS:
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      Active:{' '}
                      <strong className="text-fiery-teal uppercase">
                        {destinationAuto?.active_scenario ?? 'destination_nominal'}
                      </strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: 'destination_nominal', label: '1. Nominal (Navigating)' },
                      { key: 'destination_obstacle_front', label: '2. Front Obstacle (Stop)' },
                      { key: 'destination_obstacle_left', label: '3. Obstacle Left (Right)' },
                      { key: 'destination_obstacle_right', label: '4. Obstacle Right (Left)' },
                      { key: 'destination_person_center', label: '5. Person in Path (Stop)' },
                      { key: 'destination_stairs_ahead', label: '6. Stairs Ahead (Stop)' },
                      { key: 'destination_sensor_failure', label: '7. Sensor Failure (Wait)' },
                      { key: 'destination_arrival', label: '8. Arrival Trigger (Arrived)' },
                    ].map((scen) => (
                      <button
                        key={scen.key}
                        onClick={() => handleSelectDestScenario(scen.key)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono transition border ${
                          destinationAuto?.active_scenario === scen.key
                            ? 'bg-fiery-teal-50 text-fiery-teal-800 border-fiery-teal font-bold shadow-2xs'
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

          {/* Directional Locomotion Controls Card */}
          <Card
            title="Directional Locomotion Controls"
            subtitle="D-Pad Control / Keyboard (W, A, S, D, Space to Stop)"
            action={
              <Badge variant={hardwareActive ? 'green' : 'amber'} className="text-[10px]">
                {controlBadge}
              </Badge>
            }
          >
            {isAnyAutoActive && (
              <div className="p-3 mb-4 rounded-xl bg-fiery-teal-50 border border-fiery-teal-300 text-fiery-teal-900 font-mono text-xs flex items-center gap-2.5 shadow-2xs">
                <ShieldCheck className="w-4 h-4 text-fiery-teal flex-shrink-0" />
                <span>
                  <strong>{isFreeAutoActive ? 'FREE AUTO' : 'DESTINATION AUTO'} ACTIVE:</strong> Autonomous Navigation holds movement authority. Manual movement controls are locked. Press STOP or Disable/Stop Auto Mode to steer manually.
                </span>
              </div>
            )}

            <div className="py-6 flex flex-col items-center justify-center">
              {/* D-Pad Layout */}
              <div className="grid grid-cols-3 gap-3 w-64 max-w-full">
                <div />
                {/* FORWARD */}
                <button
                  disabled={isEmergency || isAnyAutoActive}
                  onClick={() => handleCommand('forward')}
                  className={`h-16 rounded-xl flex flex-col items-center justify-center transition border font-mono font-bold text-xs uppercase shadow-xs ${
                    activeKey === 'forward'
                      ? 'bg-fiery-teal text-white border-fiery-teal scale-95 shadow-md'
                      : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300 hover:border-fiery-teal/50'
                  } disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <ArrowUp className="w-5 h-5 mb-0.5" />
                  <span>FORWARD</span>
                </button>
                <div />

                {/* TURN LEFT */}
                <button
                  disabled={isEmergency || isAnyAutoActive}
                  onClick={() => handleCommand('left')}
                  className={`h-16 rounded-xl flex flex-col items-center justify-center transition border font-mono font-bold text-xs uppercase shadow-xs ${
                    activeKey === 'left'
                      ? 'bg-fiery-teal text-white border-fiery-teal scale-95 shadow-md'
                      : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300 hover:border-fiery-teal/50'
                  } disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <ArrowLeft className="w-5 h-5 mb-0.5" />
                  <span>LEFT</span>
                </button>

                {/* STOP (Center) - ALWAYS ACTIVE */}
                <button
                  onClick={() => handleCommand('stop')}
                  className={`h-16 rounded-xl flex flex-col items-center justify-center transition border font-mono font-bold text-xs uppercase shadow-xs ${
                    activeKey === 'stop' || status?.last_command === 'stop'
                      ? 'bg-fiery-crimson text-white border-fiery-crimson shadow-sm'
                      : 'bg-fiery-crimson-50 hover:bg-fiery-crimson-100 text-fiery-crimson border-fiery-crimson-300'
                  }`}
                >
                  <Square className="w-5 h-5 mb-0.5" />
                  <span>STOP</span>
                </button>

                {/* TURN RIGHT */}
                <button
                  disabled={isEmergency || isAnyAutoActive}
                  onClick={() => handleCommand('right')}
                  className={`h-16 rounded-xl flex flex-col items-center justify-center transition border font-mono font-bold text-xs uppercase shadow-xs ${
                    activeKey === 'right'
                      ? 'bg-fiery-teal text-white border-fiery-teal scale-95 shadow-md'
                      : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300 hover:border-fiery-teal/50'
                  } disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <ArrowRight className="w-5 h-5 mb-0.5" />
                  <span>RIGHT</span>
                </button>

                <div />
                {/* BACKWARD */}
                <button
                  disabled={isEmergency || isAnyAutoActive}
                  onClick={() => handleCommand('backward')}
                  className={`h-16 rounded-xl flex flex-col items-center justify-center transition border font-mono font-bold text-xs uppercase shadow-xs ${
                    activeKey === 'backward'
                      ? 'bg-fiery-teal text-white border-fiery-teal scale-95 shadow-md'
                      : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300 hover:border-fiery-teal/50'
                  } disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <ArrowDown className="w-5 h-5 mb-0.5" />
                  <span>BACKWARD</span>
                </button>
                <div />
              </div>

              {/* Secondary Posture Controls: STAND / SIT */}
              <div className="mt-8 flex items-center gap-4 w-full max-w-sm justify-center">
                <button
                  disabled={isEmergency || isAnyAutoActive}
                  onClick={() => handleCommand('stand')}
                  className="flex-1 py-3 px-4 rounded-xl bg-white hover:bg-fiery-teal-50 border border-slate-300 hover:border-fiery-teal text-fiery-teal font-mono font-bold text-xs tracking-wider uppercase transition shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  STAND UP
                </button>
                <button
                  disabled={isEmergency || isAnyAutoActive}
                  onClick={() => handleCommand('sit')}
                  className="flex-1 py-3 px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 hover:border-fiery-rust text-slate-700 hover:text-fiery-rust font-mono font-bold text-xs tracking-wider uppercase transition shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  SIT DOWN
                </button>
              </div>

              <div className="mt-4 text-[11px] font-mono text-slate-500 text-center">
                Press and hold arrow keys or <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">W</kbd>, <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">A</kbd>, <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">S</kbd>, <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">D</kbd>. Releases automatically trigger STOP.
              </div>
            </div>
          </Card>

          {/* Command Acknowledgement / Result Feedback */}
          {lastAck && (
            <div
              className={`p-3.5 rounded-xl border font-mono text-xs flex items-center justify-between shadow-xs ${
                lastAck.success
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-fiery-crimson-50 border-fiery-crimson-200 text-fiery-crimson-800'
              }`}
            >
              <span>{lastAck.msg}</span>
              <span className="text-[10px] text-slate-400">{lastAck.time}</span>
            </div>
          )}
        </div>

        {/* Right Column: Speed Sliders, Hardware Lock & E-Stop */}
        <div className="space-y-6">
          {/* Prominent Emergency Stop Button */}
          <Card title="Emergency Interlock">
            <div className="text-center py-2 space-y-3">
              <button
                onClick={handleEStop}
                className="w-full py-5 rounded-2xl bg-gradient-to-b from-fiery-crimson to-fiery-crimson-700 hover:from-fiery-crimson-600 hover:to-fiery-crimson-800 text-white font-mono font-extrabold text-sm sm:text-base uppercase tracking-widest border border-fiery-crimson shadow-md transition active:scale-95"
              >
                EMERGENCY STOP
              </button>
              <p className="text-[11px] font-mono text-slate-500">
                Immediately arrests locomotion and locks safety gate. Shortcut: <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">ESC</kbd>
              </p>
            </div>
          </Card>

          {/* Configurable Speed & Duration */}
          <Card title="Simulation Parameters" subtitle="Tuning Parameters for Virtual Gait">
            <div className="space-y-4 font-mono text-xs">
              <div>
                <div className="flex justify-between text-slate-700 mb-1">
                  <span>VIRTUAL SPEED:</span>
                  <span className="text-fiery-teal font-bold">{speed.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="2.0"
                  step="0.1"
                  value={speed}
                  onChange={(e) => setSpeed(parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-fiery-teal"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-700 mb-1">
                  <span>COMMAND DURATION:</span>
                  <span className="text-fiery-teal font-bold">{duration.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="3.0"
                  step="0.5"
                  value={duration}
                  onChange={(e) => setDuration(parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-fiery-teal"
                />
              </div>
            </div>
          </Card>

          {/* Hardware Status & Interlock Notice */}
          <Card title="Physical Hardware Interlock">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 font-mono text-xs">
              {isEmergency ? (
                <>
                  <div className="flex items-center gap-2 text-fiery-crimson font-semibold">
                    <ShieldAlert className="w-4 h-4 text-fiery-crimson" />
                    <span>E-STOP ENGAGED (STOPPED)</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-tight">
                    Emergency Stop is active. Hardware execution is blocked (safety_state=ESTOP) and servos are released.
                  </p>
                </>
              ) : hardwareActive ? (
                <>
                  <div className="flex items-center gap-2 text-emerald-700 font-semibold">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>HARDWARE CONNECTED</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-tight">
                    Commands route via Render to Raspberry Pi 5 Robot Agent, gated by LocalSafetyAuthority &amp; Watchdog.
                  </p>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-fiery-rust font-semibold">
                    <Lock className="w-4 h-4 text-fiery-rust" />
                    <span>
                      {status?.robot_connected && status?.hardware_enabled && !status?.hardware_ready
                        ? 'HARDWARE INIT FAILED'
                        : 'HARDWARE DISABLED'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-tight">
                    {status?.robot_connected
                      ? 'Pi Robot Agent is connected, but hardware execution is disabled or not ready on the Pi.'
                      : 'No ready Robot Agent connected. Browser controls never access PCA9685 directly.'}
                  </p>
                  <button
                    onClick={() => setShowHardwareWarning(true)}
                    className="w-full mt-2 py-1.5 px-3 rounded bg-white hover:bg-slate-50 text-slate-700 text-[10px] uppercase font-bold tracking-wider transition border border-slate-300"
                  >
                    HARDWARE SAFETY DETAILS
                  </button>
                </>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Hardware Warning Modal */}
      {showHardwareWarning && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-6 rounded-2xl bg-white border border-slate-300 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-fiery-rust font-mono font-bold text-sm">
              <AlertTriangle className="w-6 h-6 text-fiery-rust flex-shrink-0" />
              <span>SAFETY INTERLOCK: HARDWARE MODE BLOCKED</span>
            </div>
            <p className="text-xs text-slate-700 font-mono leading-relaxed">
              Per strict project safety rules, the robot hardware (12x DS3225 digital servos and PCA9685 PWM driver) must NEVER be controlled directly from a browser UI without full bench stand verification.
            </p>
            <p className="text-xs text-slate-500 font-mono">
              Physical hardware integration is planned for Stage 4 under tethered test stand conditions.
            </p>
            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setShowHardwareWarning(false)}
                className="px-4 py-2 rounded-lg bg-fiery-teal hover:bg-fiery-teal-600 text-white font-mono font-bold text-xs uppercase tracking-wider transition shadow-sm"
              >
                UNDERSTOOD & KEEP SIMULATED
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
