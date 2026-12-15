import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Gamepad2,
  Lock,
  PowerOff,
  ShieldAlert,
  ShieldCheck,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  AutoModeStatus,
  DestinationAutoStatus,
  getDashboardModeInfo,
  LiveVisionFrame,
  RobotStatus,
  TabType,
} from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { SimulatedBanner } from '../components/common/SimulatedBanner';
import { LiveCameraPanel } from '../components/common/LiveCameraPanel';
import { sendCommand } from '../services/api';

interface ManualControlPageProps {
  status: RobotStatus | null;
  autoMode: AutoModeStatus | null;
  destinationAuto: DestinationAutoStatus | null;
  visionFrame: LiveVisionFrame | null;
  socketConnected: boolean;
  onRefreshStatus: () => void;
  onEmergencyStop: () => void;
  onResetEmergencyStop: () => void;
  onNavigateTab: (tab: TabType) => void;
}

export const ManualControlPage: React.FC<ManualControlPageProps> = ({
  status,
  autoMode,
  destinationAuto,
  visionFrame,
  socketConnected,
  onRefreshStatus,
  onEmergencyStop,
  onResetEmergencyStop,
  onNavigateTab,
}) => {
  const [speed, setSpeed] = useState<number>(1.0);
  const [duration, setDuration] = useState<number>(1.0);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [lastAck, setLastAck] = useState<{ success: boolean; msg: string; time: string } | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [showHardwareWarning, setShowHardwareWarning] = useState(false);

  const { hardwareActive, emergencyStop: isEmergency, controlBadge } = getDashboardModeInfo(status);
  const isFreeAutoActive = Boolean(autoMode?.enabled && autoMode?.state === 'ACTIVE');
  const isDestNavigating = Boolean(
    destinationAuto?.enabled &&
      (destinationAuto?.state === 'NAVIGATING' || destinationAuto?.state === 'OBSTACLE_AVOIDANCE')
  );
  const isAnyAutoActive = isFreeAutoActive || isDestNavigating;

  const isManualBlocked = isEmergency || isAnyAutoActive;
  const manualBlockReason = isEmergency
    ? 'BLOCKED (EMERGENCY STOP ENGAGED)'
    : isFreeAutoActive
      ? 'BLOCKED (FREE AUTO ACTIVE)'
      : isDestNavigating
        ? 'BLOCKED (DESTINATION AUTO ACTIVE)'
        : null;

  const robotConnected = Boolean(status?.robot_connected);

  const handleCommand = async (cmd: string) => {
    if (isSending && cmd !== 'stop') return;

    if (isEmergency && cmd !== 'stop') {
      setLastAck({
        success: false,
        msg: 'Emergency Stop is engaged. Reset E-Stop before issuing manual movement commands.',
        time: new Date().toLocaleTimeString(),
      });
      return;
    }

    if (isAnyAutoActive && cmd !== 'stop') {
      const activeModeName = isFreeAutoActive ? 'Free Auto Mode' : 'Destination Auto Mode';
      setLastAck({
        success: false,
        msg: `${activeModeName} holds movement authority. Pause or stop automation on the Full Automation page before manual steering.`,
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

  // WASD + Arrow keys keyboard control with release-to-stop safety policy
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

    const isInputTarget = (target: EventTarget | null) =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isInputTarget(e.target) || e.repeat) return;

      if (e.code === 'Escape') {
        onEmergencyStop();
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
      if (isInputTarget(e.target)) return;

      const targetCmd = keyMap[e.code];
      if (targetCmd && targetCmd !== 'stop') {
        e.preventDefault();
        setActiveKey(null);
        handleCommand('stop');
      }
    };

    const handleWindowBlur = () => {
      if (activeKey && activeKey !== 'stop') {
        setActiveKey(null);
        handleCommand('stop');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [duration, speed, isEmergency, isAnyAutoActive, activeKey]);

  return (
    <div className="space-y-6">
      <SimulatedBanner status={status} />

      {/* Emergency Alert Banner if Active */}
      {isEmergency && (
        <div className="p-4 rounded-xl bg-fiery-crimson-50 border-2 border-fiery-crimson text-fiery-crimson-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-6 h-6 text-fiery-crimson flex-shrink-0" />
            <div>
              <h4 className="font-mono font-bold text-sm tracking-wider uppercase text-fiery-crimson-900">
                EMERGENCY STOP ENGAGED
              </h4>
              <p className="text-xs text-fiery-crimson-700 font-mono">
                All locomotion commands are locked out in SAFE_IDLE / STOP. Reset E-Stop to resume.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onResetEmergencyStop}
            className="px-4 py-2 rounded-lg bg-fiery-crimson text-white font-mono font-bold text-xs uppercase tracking-wider hover:bg-fiery-crimson-600 transition shadow shrink-0"
          >
            RESET E-STOP
          </button>
        </div>
      )}

      {/* Clean Two-Column Layout: Left = Manual Control, Right = Live Camera */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN – MANUAL CONTROL */}
        <div className="lg:col-span-5 space-y-5">
          <Card
            title={
              <span className="flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-fiery-teal" />
                <span>Manual Control</span>
              </span>
            }
            subtitle="D-Pad & WASD Steering (Release-to-Stop)"
            action={
              <Badge variant={hardwareActive ? 'green' : 'amber'} className="text-[10px]">
                {controlBadge}
              </Badge>
            }
          >
            <div className="space-y-5">
              {/* Connection & Authority Status Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono text-xs">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[10px] text-slate-500 uppercase block">
                    CONTROL CONNECTION
                  </span>
                  <div className="flex items-center gap-1.5 font-bold">
                    {socketConnected ? (
                      <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <WifiOff className="w-3.5 h-3.5 text-fiery-crimson" />
                    )}
                    <span className={socketConnected ? 'text-emerald-700' : 'text-fiery-crimson'}>
                      {socketConnected ? 'BACKEND ONLINE' : 'BACKEND OFFLINE'}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-500 block">
                    {robotConnected
                      ? 'Pi 5 Agent Linked'
                      : 'No Pi Agent (Simulation)'}
                  </span>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[10px] text-slate-500 uppercase block">
                    MANUAL AUTHORITY
                  </span>
                  <div className="flex items-center gap-1.5 font-bold">
                    {isManualBlocked ? (
                      <Lock className="w-3.5 h-3.5 text-fiery-crimson" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    )}
                    <span className={isManualBlocked ? 'text-fiery-crimson' : 'text-emerald-700'}>
                      {isManualBlocked ? 'BLOCKED' : 'ENABLED'}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-500 block truncate" title={manualBlockReason || 'Ready for manual commands'}>
                    {isManualBlocked
                      ? isEmergency
                        ? 'Emergency Stop active'
                        : 'Automation active'
                      : hardwareActive
                        ? 'Hardware safety-gated'
                        : 'Simulation mode'}
                  </span>
                </div>
              </div>

              {/* Autonomous Authority Conflict Banner */}
              {isAnyAutoActive && (
                <div className="p-3 rounded-xl bg-fiery-teal-50 border border-fiery-teal-300 text-fiery-teal-900 font-mono text-xs flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="w-4 h-4 text-fiery-teal flex-shrink-0 mt-0.5" />
                    <span>
                      <strong>{isFreeAutoActive ? 'FREE AUTO' : 'DESTINATION AUTO'} ACTIVE:</strong>{' '}
                      Manual directional control is locked while autonomous navigation holds movement authority.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('automation')}
                    className="self-start px-3 py-1 rounded-lg bg-white hover:bg-slate-50 border border-fiery-teal-300 text-[11px] font-bold text-fiery-teal-800 transition"
                  >
                    Manage in Full Automation →
                  </button>
                </div>
              )}

              {/* Directional D-Pad */}
              <div className="py-2 flex flex-col items-center justify-center">
                <div className="grid grid-cols-3 gap-3 w-full max-w-[270px]">
                  <div />
                  {/* FORWARD */}
                  <button
                    type="button"
                    disabled={isManualBlocked}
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

                  {/* LEFT */}
                  <button
                    type="button"
                    disabled={isManualBlocked}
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

                  {/* CENTER STOP */}
                  <button
                    type="button"
                    onClick={() => handleCommand('stop')}
                    className={`h-16 rounded-xl flex flex-col items-center justify-center transition border font-mono font-bold text-xs uppercase shadow-xs ${
                      activeKey === 'stop' || status?.last_command === 'stop'
                        ? 'bg-fiery-crimson text-white border-fiery-crimson shadow-sm'
                        : 'bg-fiery-crimson-50 hover:bg-fiery-crimson-100 text-fiery-crimson border-fiery-crimson-300'
                    }`}
                  >
                    <Square className="w-5 h-5 mb-0.5 fill-current" />
                    <span>STOP</span>
                  </button>

                  {/* RIGHT */}
                  <button
                    type="button"
                    disabled={isManualBlocked}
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
                    type="button"
                    disabled={isManualBlocked}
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

                {/* Large Dedicated STOP Button */}
                <button
                  type="button"
                  onClick={() => handleCommand('stop')}
                  className="mt-4 w-full py-3.5 rounded-xl bg-fiery-crimson hover:bg-fiery-crimson-600 text-white font-mono font-extrabold text-sm uppercase tracking-widest border border-fiery-crimson flex items-center justify-center gap-2 shadow-md transition active:scale-[0.98]"
                >
                  <Square className="w-4 h-4 fill-current" />
                  <span>STOP LOCOMOTION</span>
                </button>

                {/* Posture Controls */}
                <div className="mt-3 flex items-center gap-3 w-full">
                  <button
                    type="button"
                    disabled={isManualBlocked}
                    onClick={() => handleCommand('stand')}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-white hover:bg-fiery-teal-50 border border-slate-300 hover:border-fiery-teal text-fiery-teal font-mono font-bold text-xs tracking-wider uppercase transition shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    STAND UP
                  </button>
                  <button
                    type="button"
                    disabled={isManualBlocked}
                    onClick={() => handleCommand('sit')}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 hover:border-fiery-rust text-slate-700 hover:text-fiery-rust font-mono font-bold text-xs tracking-wider uppercase transition shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    SIT DOWN
                  </button>
                </div>

                {/* Keyboard Controls Hint */}
                <div className="mt-3 text-[11px] font-mono text-slate-500 text-center">
                  Keyboard:{' '}
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">W</kbd>{' '}
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">A</kbd>{' '}
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">S</kbd>{' '}
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">D</kbd>{' '}
                  or Arrows • <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">SPACE</kbd> Stop •{' '}
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">ESC</kbd> E-Stop
                </div>
              </div>

              {/* Virtual Speed & Duration Sliders */}
              <div className="pt-3 border-t border-slate-200 grid grid-cols-2 gap-4 font-mono text-xs">
                <div>
                  <div className="flex justify-between text-slate-700 mb-1">
                    <span className="text-[11px]">SPEED</span>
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
                    <span className="text-[11px]">DURATION</span>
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

              {/* Command Feedback */}
              {lastAck && (
                <div
                  className={`p-3 rounded-xl border font-mono text-xs flex items-center justify-between gap-2 ${
                    lastAck.success
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-fiery-crimson-50 border-fiery-crimson-200 text-fiery-crimson-800'
                  }`}
                >
                  <span className="break-words">{lastAck.msg}</span>
                  <span className="text-[10px] text-slate-400 shrink-0">{lastAck.time}</span>
                </div>
              )}
            </div>
          </Card>

          {/* Local Safety Interlock & Emergency Stop */}
          <Card title="Safety Interlock & E-Stop">
            <div className="space-y-3 font-mono text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                {isEmergency ? (
                  <div className="flex items-center gap-2 text-fiery-crimson font-semibold">
                    <ShieldAlert className="w-4 h-4 text-fiery-crimson" />
                    <span>E-STOP ENGAGED (SAFE_IDLE / STOP)</span>
                  </div>
                ) : hardwareActive ? (
                  <div className="flex items-center gap-2 text-emerald-700 font-semibold">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>HARDWARE CONNECTED &amp; SAFETY GATED</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-fiery-rust font-semibold">
                      <Lock className="w-4 h-4 text-fiery-rust" />
                      <span>
                        {robotConnected && status?.hardware_enabled && !status?.hardware_ready
                          ? 'HARDWARE INIT FAILED'
                          : 'HARDWARE DISABLED (SAFE SIM)'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowHardwareWarning(true)}
                      className="text-[10px] text-slate-600 hover:text-slate-900 underline shrink-0"
                    >
                      Details
                    </button>
                  </div>
                )}
                <p className="text-[11px] text-slate-500 leading-tight">
                  {isEmergency
                    ? 'Hardware execution is blocked (safety_state=ESTOP) and physical actuators are halted.'
                    : hardwareActive
                      ? 'Commands route to Pi 5 Robot Agent via LocalSafetyAuthority & Watchdog.'
                      : 'SPOTMICRO_HARDWARE_ENABLED=false. Servos are strictly decoupled.'}
                </p>
              </div>

              {isEmergency ? (
                <button
                  type="button"
                  onClick={onResetEmergencyStop}
                  className="w-full py-3 rounded-xl bg-fiery-amber hover:bg-fiery-amber-600 text-white font-mono font-extrabold text-xs uppercase tracking-widest transition flex items-center justify-center gap-2 shadow-sm"
                >
                  <ShieldAlert className="w-4 h-4" />
                  <span>RESET EMERGENCY STOP</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onEmergencyStop}
                  className="w-full py-3 rounded-xl bg-gradient-to-b from-fiery-crimson to-fiery-crimson-700 hover:from-fiery-crimson-600 hover:to-fiery-crimson-800 text-white font-mono font-extrabold text-xs uppercase tracking-widest border border-fiery-crimson transition flex items-center justify-center gap-2 shadow-md active:scale-[0.98]"
                >
                  <PowerOff className="w-4 h-4" />
                  <span>EMERGENCY STOP (E-STOP)</span>
                </button>
              )}
            </div>
          </Card>
        </div>

        {/* RIGHT COLUMN – LIVE CAMERA */}
        <div className="lg:col-span-7">
          <Card
            title={
              <span className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-fiery-teal" />
                <span>Live Raspberry Pi CSI Camera</span>
              </span>
            }
            subtitle="Authenticated Socket.IO Video Stream &amp; AI Detection Overlay"
            action={
              <Badge
                variant={
                  visionFrame?.camera_live && !visionFrame?.simulated && !visionFrame?.stale
                    ? 'green'
                    : 'red'
                }
                className="text-[10px]"
              >
                {visionFrame?.camera_live && !visionFrame?.simulated && !visionFrame?.stale
                  ? 'STREAM LIVE'
                  : 'STREAM OFFLINE'}
              </Badge>
            }
          >
            <LiveCameraPanel
              visionFrame={visionFrame}
              status={status}
              socketConnected={socketConnected}
              onNavigateSettings={() => onNavigateTab('settings')}
            />
          </Card>
        </div>
      </div>

      {/* Hardware Safety Interlock Modal */}
      {showHardwareWarning && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-6 rounded-2xl bg-white border border-slate-300 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-fiery-rust font-mono font-bold text-sm">
              <AlertTriangle className="w-6 h-6 text-fiery-rust flex-shrink-0" />
              <span>SAFETY INTERLOCK: HARDWARE DECOUPLED</span>
            </div>
            <p className="text-xs text-slate-700 font-mono leading-relaxed">
              Physical servos (12x DS3225 / PCA9685) remain strictly disabled while{' '}
              <code>SPOTMICRO_HARDWARE_ENABLED=false</code>. Browser controls never access hardware directly.
            </p>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowHardwareWarning(false)}
                className="px-4 py-2 rounded-lg bg-fiery-teal hover:bg-fiery-teal-600 text-white font-mono font-bold text-xs uppercase tracking-wider transition shadow-sm"
              >
                UNDERSTOOD
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
