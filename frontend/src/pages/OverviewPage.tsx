import React from 'react';
import { 
  Activity, 
  AlertCircle, 
  ArrowUpRight, 
  Battery, 
  Camera, 
  Compass, 
  Cpu, 
  Eye, 
  Flame, 
  Navigation, 
  Radio, 
  ShieldCheck, 
  Zap 
} from 'lucide-react';
import {
  getDashboardModeInfo,
  getUltrasonicMonitorState,
  LiveUltrasonicTelemetry,
  NavigationData,
  RobotStatus,
  TelemetryData,
} from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { SimulatedBanner } from '../components/common/SimulatedBanner';

interface OverviewPageProps {
  status: RobotStatus | null;
  telemetry: TelemetryData | null;
  liveUltrasonic?: LiveUltrasonicTelemetry | null;
  navigation: NavigationData | null;
  onNavigateTab: (tab: any) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  status,
  telemetry,
  liveUltrasonic = null,
  navigation,
  onNavigateTab,
}) => {
  const { hardwareActive, emergencyStop: isEmergency, modeTitle } = getDashboardModeInfo(status);
  const { connectionState: ultraState, isLive: ultraLive, statusLabel: ultraLabel } =
    getUltrasonicMonitorState(liveUltrasonic, status);
  const decisionCmd = navigation?.decision?.command ?? 'STOP';
  const decisionReason = navigation?.decision?.reason ?? 'Initial safe state';

  const useLiveDistances =
    ultraLive || ultraState === 'OFFLINE' || ultraState === 'UNAVAILABLE' || ultraState === 'CONNECTING';
  const frontDist = useLiveDistances ? (ultraLive ? liveUltrasonic?.front_distance_cm : null) : telemetry?.ultrasonic?.front?.distance_cm;
  const leftDist = useLiveDistances ? (ultraLive ? liveUltrasonic?.left_distance_cm : null) : telemetry?.ultrasonic?.left?.distance_cm;
  const rightDist = useLiveDistances ? (ultraLive ? liveUltrasonic?.right_distance_cm : null) : telemetry?.ultrasonic?.right?.distance_cm;
  const rearDist = useLiveDistances ? (ultraLive ? liveUltrasonic?.rear_distance_cm : null) : telemetry?.ultrasonic?.rear?.distance_cm;

  const roll = telemetry?.imu?.roll ?? 0;
  const pitch = telemetry?.imu?.pitch ?? 0;
  const heading = telemetry?.imu?.heading ?? 0;

  return (
    <div className="space-y-6">
      {/* Top Simulation / Hardware Status Banner */}
      <SimulatedBanner status={status} />

      {/* 4 Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Connection & Mode */}
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-slate-500 uppercase tracking-wider">SYSTEM MODE</span>
            <Cpu className={`w-4 h-4 ${hardwareActive ? 'text-emerald-600' : 'text-fiery-teal'}`} />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={`text-xl font-bold font-mono ${hardwareActive ? 'text-emerald-700' : 'text-slate-800'}`}>
              {modeTitle}
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs font-mono text-slate-500 border-t border-slate-100 pt-2">
            <span>{hardwareActive ? 'Hardware Status:' : 'Hardware Lock:'}</span>
            <span
              className={`font-semibold ${
                isEmergency
                  ? 'text-fiery-crimson'
                  : hardwareActive
                    ? 'text-emerald-700'
                    : 'text-fiery-teal'
              }`}
            >
              {isEmergency
                ? 'ESTOP STOPPED'
                : hardwareActive
                  ? 'HARDWARE CONNECTED'
                  : status?.robot_connected && status?.hardware_enabled && !status?.hardware_ready
                    ? 'INIT FAILED'
                    : status?.robot_connected
                      ? 'PI CONNECTED (DISABLED)'
                      : 'DECOUPLED'}
            </span>
          </div>
        </Card>

        {/* Card 2: Locomotion & Posture */}
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-slate-500 uppercase tracking-wider">LAST COMMAND</span>
            <Activity className="w-4 h-4 text-fiery-rust" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={`text-xl font-bold font-mono uppercase ${isEmergency ? 'text-fiery-crimson' : 'text-fiery-teal'}`}>
              {status?.last_command ?? 'STOP'}
            </span>
            <span className="text-xs font-mono text-slate-400">({status?.current_posture ?? 'stand'})</span>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs font-mono text-slate-500 border-t border-slate-100 pt-2">
            <span>Safety State:</span>
            <span className={isEmergency ? 'text-fiery-crimson font-bold' : 'text-fiery-teal font-semibold'}>
              {isEmergency ? 'E-STOPPED' : 'NOMINAL'}
            </span>
          </div>
        </Card>

        {/* Card 3: AI Vision Decision */}
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-slate-500 uppercase tracking-wider">AI DECISION</span>
            <Eye className="w-4 h-4 text-fiery-amber" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono text-fiery-rust">
              {decisionCmd}
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs font-mono text-slate-500 border-t border-slate-100 pt-2 truncate">
            <span className="truncate" title={decisionReason}>
              {decisionReason.slice(0, 30)}...
            </span>
          </div>
        </Card>

        {/* Card 4: Battery & Power */}
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-slate-500 uppercase tracking-wider">BATTERY (2S LIPO)</span>
            <Battery className="w-4 h-4 text-fiery-teal" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono text-slate-800">
              {status?.battery?.percentage ?? 85}%
            </span>
            <span className="text-xs font-mono text-slate-400">({status?.battery?.voltage ?? 7.8}V)</span>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs font-mono text-slate-500 border-t border-slate-100 pt-2">
            <span>Power State:</span>
            <span className="text-fiery-teal font-semibold uppercase">
              {status?.battery?.status ?? 'nominal'}
            </span>
          </div>
        </Card>
      </div>

      {/* Main Grid: Ultrasonic Radar + IMU Attitude + AI Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Ultrasonic Proximity Radar Widget */}
        <Card
          title="Ultrasonic Proximity Map"
          subtitle={
            ultraLive
              ? 'HC-SR04 Quad-Transducer Array (Live Pi 5)'
              : 'HC-SR04 Quad-Transducer Array (Simulated)'
          }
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
              {ultraLabel}
            </Badge>
          }
        >
          <div className="relative py-4 flex flex-col items-center justify-center">
            {/* Visual Quadruped Body Representation */}
            <div className="relative w-48 h-48 border border-slate-200 rounded-full flex items-center justify-center bg-slate-50/80">
              {/* Concentric distance rings */}
              <div className="absolute inset-4 border border-slate-200/90 rounded-full" />
              <div className="absolute inset-10 border border-slate-200/60 rounded-full" />
              <div className="absolute inset-16 border border-slate-200/40 rounded-full" />

              {/* Robot Chassis Graphic */}
              <div className="w-16 h-24 border-2 border-fiery-teal rounded-lg bg-fiery-teal-50 flex flex-col items-center justify-center shadow-xs">
                <span className="text-[10px] font-mono font-bold text-fiery-teal">SPOT</span>
                <span className="text-[9px] font-mono text-slate-500">MICRO</span>
              </div>

              {/* Front Distance Badge */}
              <div className="absolute top-1 flex flex-col items-center">
                <span className="text-[10px] font-mono text-slate-500">FRONT</span>
                <span className={`text-xs font-mono font-bold ${frontDist !== null && frontDist !== undefined && frontDist < 30 ? 'text-fiery-crimson' : frontDist !== null && frontDist !== undefined && frontDist < 65 ? 'text-fiery-amber' : 'text-fiery-teal'}`}>
                  {frontDist !== null && frontDist !== undefined ? `${frontDist.toFixed(1)} cm` : 'FAULT'}
                </span>
              </div>

              {/* Rear Distance Badge */}
              <div className="absolute bottom-1 flex flex-col items-center">
                <span className={`text-xs font-mono font-bold ${rearDist !== null && rearDist !== undefined && rearDist < 35 ? 'text-fiery-amber' : 'text-fiery-teal'}`}>
                  {rearDist !== null && rearDist !== undefined ? `${rearDist.toFixed(1)} cm` : 'FAULT'}
                </span>
                <span className="text-[10px] font-mono text-slate-500">REAR</span>
              </div>

              {/* Left Distance Badge */}
              <div className="absolute left-1 flex flex-col items-center">
                <span className="text-[10px] font-mono text-slate-500">LEFT</span>
                <span className={`text-xs font-mono font-bold ${leftDist !== null && leftDist !== undefined && leftDist < 35 ? 'text-fiery-amber' : 'text-fiery-teal'}`}>
                  {leftDist !== null && leftDist !== undefined ? `${leftDist.toFixed(1)} cm` : 'FAULT'}
                </span>
              </div>

              {/* Right Distance Badge */}
              <div className="absolute right-1 flex flex-col items-center">
                <span className="text-[10px] font-mono text-slate-500">RIGHT</span>
                <span className={`text-xs font-mono font-bold ${rightDist !== null && rightDist !== undefined && rightDist < 35 ? 'text-fiery-amber' : 'text-fiery-teal'}`}>
                  {rightDist !== null && rightDist !== undefined ? `${rightDist.toFixed(1)} cm` : 'FAULT'}
                </span>
              </div>
            </div>

            <div className="mt-4 w-full grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="p-2 rounded bg-slate-50 border border-slate-200">
                <span className="text-slate-500 text-[10px] block">STOP THRESHOLD</span>
                <span className="text-fiery-crimson font-bold">&lt; 30.0 cm</span>
              </div>
              <div className="p-2 rounded bg-slate-50 border border-slate-200">
                <span className="text-slate-500 text-[10px] block">CAUTION THRESHOLD</span>
                <span className="text-fiery-amber font-bold">&lt; 65.0 cm</span>
              </div>
            </div>
          </div>
        </Card>

        {/* Center Column: IMU Orientation & Attitude */}
        <Card
          title="BNO055 IMU State"
          subtitle="Orientation, Roll/Pitch Horizon (Simulated)"
          action={
            <Badge variant="amber" className="text-[10px]">
              SIMULATED
            </Badge>
          }
        >
          <div className="space-y-4 py-2">
            {/* Horizon Indicator Graphic */}
            <div className="h-32 rounded-lg bg-slate-50 border border-slate-200 relative overflow-hidden flex items-center justify-center">
              {/* Pitch grid lines */}
              <div className="absolute inset-0 flex flex-col justify-between py-3 opacity-25 pointer-events-none">
                <div className="w-full border-t border-fiery-teal/40" />
                <div className="w-full border-t border-fiery-teal/40" />
                <div className="w-full border-t border-fiery-teal/40" />
              </div>

              {/* Artificial Horizon Pitch/Roll Bar */}
              <div 
                className="w-48 h-[2px] bg-fiery-teal shadow-xs transition-transform duration-300"
                style={{
                  transform: `translateY(${Math.max(-40, Math.min(40, pitch * 2))}px) rotate(${Math.max(-45, Math.min(45, roll))}deg)`
                }}
              />

              {/* Center reticle */}
              <div className="w-3 h-3 rounded-full border border-fiery-rust z-10" />
              
              <div className="absolute bottom-2 left-2 text-[10px] font-mono text-slate-500">
                MAX TILT: ±20.0°
              </div>
              <div className={`absolute bottom-2 right-2 text-[10px] font-mono font-bold ${Math.abs(roll) > 20 || Math.abs(pitch) > 20 ? 'text-fiery-crimson' : 'text-fiery-teal'}`}>
                {Math.abs(roll) > 20 || Math.abs(pitch) > 20 ? 'TILT EXCEEDED' : 'STABLE'}
              </div>
            </div>

            {/* Readout values */}
            <div className="grid grid-cols-3 gap-2 text-center font-mono">
              <div className="p-2 rounded bg-slate-50 border border-slate-200">
                <span className="text-[10px] text-slate-500 block">ROLL</span>
                <span className={`text-sm font-bold ${Math.abs(roll) > 20 ? 'text-fiery-crimson' : 'text-slate-800'}`}>
                  {roll.toFixed(1)}°
                </span>
              </div>

              <div className="p-2 rounded bg-slate-50 border border-slate-200">
                <span className="text-[10px] text-slate-500 block">PITCH</span>
                <span className={`text-sm font-bold ${Math.abs(pitch) > 20 ? 'text-fiery-crimson' : 'text-slate-800'}`}>
                  {pitch.toFixed(1)}°
                </span>
              </div>

              <div className="p-2 rounded bg-slate-50 border border-slate-200">
                <span className="text-[10px] text-slate-500 block">HEADING</span>
                <span className="text-sm font-bold text-slate-800">
                  {heading.toFixed(1)}°
                </span>
              </div>
            </div>
          </div>
        </Card>

        {/* Right Column: AI Vision Status & Decision Snippet */}
        <Card
          title="AI Perception Overview"
          subtitle="YOLO11n Navigation Engine Output"
          action={
            <button
              onClick={() => onNavigateTab('vision')}
              className="text-fiery-teal hover:text-fiery-teal-700 text-xs font-mono font-semibold flex items-center gap-1 transition"
            >
              <span>Vision Tab</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          <div className="space-y-4">
            {/* Synthetic Video Thumbnail */}
            <div className="h-32 rounded-lg bg-slate-900 border border-slate-200 relative overflow-hidden flex items-center justify-center group shadow-xs">
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
              <Camera className="w-8 h-8 text-slate-500 group-hover:text-fiery-amber transition" />
              <div className="absolute top-2 left-2">
                <Badge variant="amber" className="text-[9px]">
                  SYNTHETIC PREVIEW
                </Badge>
              </div>
              <div className="absolute bottom-2 left-2 text-[11px] font-mono text-slate-200">
                Model: spotmicro_yolo11n_v1
              </div>
              <div className="absolute bottom-2 right-2 text-[10px] font-mono text-fiery-amber font-semibold">
                {navigation?.fps ?? 28} FPS
              </div>
            </div>

            {/* Active AI Decision Banner */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 font-mono">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-500">NAVIGATION ACTION:</span>
                <Badge variant={decisionCmd === 'STOP' ? 'red' : decisionCmd === 'FORWARD' ? 'green' : 'amber'}>
                  {decisionCmd}
                </Badge>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block mb-1">RATIONALE:</span>
                <p className="text-xs text-slate-700 leading-relaxed bg-white p-2 rounded border border-slate-200 shadow-2xs">
                  {decisionReason}
                </p>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
