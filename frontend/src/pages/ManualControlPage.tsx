import React, { useEffect, useState } from 'react';
import { 
  AlertTriangle, 
  ArrowDown, 
  ArrowLeft, 
  ArrowRight, 
  ArrowUp, 
  Flame, 
  Gamepad2, 
  Lock, 
  PowerOff, 
  RotateCcw, 
  RotateCw, 
  ShieldAlert, 
  Sliders, 
  Square 
} from 'lucide-react';
import { RobotStatus } from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { SimulatedBanner } from '../components/common/SimulatedBanner';
import { sendCommand, triggerEmergencyStop, resetEmergencyStop } from '../services/api';

interface ManualControlPageProps {
  status: RobotStatus | null;
  onRefreshStatus: () => void;
}

export const ManualControlPage: React.FC<ManualControlPageProps> = ({
  status,
  onRefreshStatus,
}) => {
  const [speed, setSpeed] = useState<number>(1.0);
  const [duration, setDuration] = useState<number>(1.0);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [lastAck, setLastAck] = useState<{ success: boolean; msg: string; time: string } | null>(null);
  const [isSending, setIsSending] = useState(false);

  // Hardware mode lock confirmation dialog state
  const [showHardwareWarning, setShowHardwareWarning] = useState(false);

  const isEmergency = status?.emergency_stop ?? false;

  const handleCommand = async (cmd: string) => {
    if (isSending) return;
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

  const handleEStop = async () => {
    try {
      const res = await triggerEmergencyStop();
      setLastAck({
        success: true,
        msg: res.message,
        time: new Date().toLocaleTimeString(),
      });
      onRefreshStatus();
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
      <SimulatedBanner />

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
        {/* Left Column: Directional Pad & Quick Actions */}
        <div className="lg:col-span-2 space-y-6">
          <Card
            title="Directional Locomotion Controls"
            subtitle="D-Pad Control / Keyboard (W, A, S, D, Space to Stop)"
            action={
              <Badge variant="amber" className="text-[10px]">
                SIMULATED ONLY
              </Badge>
            }
          >
            <div className="py-6 flex flex-col items-center justify-center">
              {/* D-Pad Layout */}
              <div className="grid grid-cols-3 gap-3 w-64 max-w-full">
                <div />
                {/* FORWARD */}
                <button
                  disabled={isEmergency}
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
                  disabled={isEmergency}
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

                {/* STOP (Center) */}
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
                  disabled={isEmergency}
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
                  disabled={isEmergency}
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
                  disabled={isEmergency}
                  onClick={() => handleCommand('stand')}
                  className="flex-1 py-3 px-4 rounded-xl bg-white hover:bg-fiery-teal-50 border border-slate-300 hover:border-fiery-teal text-fiery-teal font-mono font-bold text-xs tracking-wider uppercase transition shadow-xs disabled:opacity-40"
                >
                  STAND UP
                </button>
                <button
                  disabled={isEmergency}
                  onClick={() => handleCommand('sit')}
                  className="flex-1 py-3 px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 hover:border-fiery-rust text-slate-700 hover:text-fiery-rust font-mono font-bold text-xs tracking-wider uppercase transition shadow-xs disabled:opacity-40"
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

          {/* Hardware Lockout Notice */}
          <Card title="Physical Hardware Mode Lock">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 font-mono text-xs">
              <div className="flex items-center gap-2 text-fiery-rust font-semibold">
                <Lock className="w-4 h-4 text-fiery-rust" />
                <span>HARDWARE DISABLED</span>
              </div>
              <p className="text-[11px] text-slate-500 leading-tight">
                To prevent accidental motor damage, physical PCA9685 servo control is locked in Stage 3.
              </p>
              <button
                onClick={() => setShowHardwareWarning(true)}
                className="w-full mt-2 py-1.5 px-3 rounded bg-white hover:bg-slate-50 text-slate-700 text-[10px] uppercase font-bold tracking-wider transition border border-slate-300"
              >
                REQUEST HARDWARE UNLOCK
              </button>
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
