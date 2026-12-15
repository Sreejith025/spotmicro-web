import React from 'react';
import { AlertTriangle, Cpu, ShieldAlert, ShieldCheck } from 'lucide-react';
import { getDashboardModeInfo, RobotStatus } from '../../types';

interface SimulatedBannerProps {
  className?: string;
  compact?: boolean;
  status?: RobotStatus | null;
}

export const SimulatedBanner: React.FC<SimulatedBannerProps> = ({
  className = '',
  compact = false,
  status = null,
}) => {
  const { hardwareActive, emergencyStop } = getDashboardModeInfo(status);

  if (hardwareActive) {
    if (compact) {
      return (
        <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-700 text-xs font-mono font-medium tracking-wide ${className}`}>
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
          <span>HARDWARE CONNECTED</span>
        </div>
      );
    }

    return (
      <div className={`flex items-center justify-between px-4 py-2.5 rounded-lg bg-emerald-50/90 backdrop-blur-md border border-emerald-200 text-slate-700 text-xs font-mono shadow-xs ${className}`}>
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <div>
            <span className="font-bold text-emerald-800 mr-2 uppercase tracking-wider">
              [HARDWARE MODE ACTIVE]
            </span>
            <span className="text-slate-600">
              Authenticated Raspberry Pi 5 Robot Agent connected &amp; ready. Commands are gated by LocalSafetyAuthority, Watchdog &amp; E-Stop.
            </span>
          </div>
        </div>
        <div className="flex-shrink-0 ml-4 hidden md:block">
          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] uppercase font-bold tracking-widest">
            HARDWARE CONNECTED
          </span>
        </div>
      </div>
    );
  }

  if (compact) {
    return (
      <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-fiery-amber-50 border border-fiery-amber-300 text-fiery-rust-700 text-xs font-mono font-medium tracking-wide ${className}`}>
        <AlertTriangle className="w-3.5 h-3.5 text-fiery-rust" />
        <span>SIMULATED / DEMO DATA</span>
      </div>
    );
  }

  return (
    <div className={`flex items-center justify-between px-4 py-2.5 rounded-lg bg-fiery-amber-50/80 backdrop-blur-md border border-fiery-amber-200/90 text-slate-700 text-xs font-mono shadow-xs ${className}`}>
      <div className="flex items-center gap-2.5">
        {emergencyStop ? (
          <ShieldAlert className="w-4 h-4 text-fiery-crimson flex-shrink-0 animate-pulse" />
        ) : (
          <Cpu className="w-4 h-4 text-fiery-rust flex-shrink-0 animate-pulse" />
        )}
        <div>
          <span className="font-bold text-fiery-rust-700 mr-2 uppercase tracking-wider">
            [SIMULATION MODE ACTIVE]
          </span>
          <span className="text-slate-600">
            {emergencyStop
              ? 'Emergency Stop is ENGAGED. Robot actuators are halted in SAFE_IDLE / STOP.'
              : status?.robot_connected && status?.hardware_enabled && !status?.hardware_ready
                ? 'Pi Robot Agent connected, but hardware initialization did not complete. Operating in safe simulation mode.'
                : status?.robot_connected
                  ? 'Pi Robot Agent connected with hardware disabled (SPOTMICRO_HARDWARE_ENABLED=false). No physical PWM is generated.'
                  : 'Hardware drivers (PCA9685/Servos/Sensors) are safely decoupled. All telemetry & movement displayed is simulated.'}
          </span>
        </div>
      </div>
      <div className="flex-shrink-0 ml-4 hidden md:block">
        {emergencyStop ? (
          <span className="px-2 py-0.5 rounded bg-fiery-crimson-50 text-fiery-crimson-800 border border-fiery-crimson-300 text-[10px] uppercase font-bold tracking-widest">
            E-STOPPED // SAFE
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded bg-fiery-amber-100 text-fiery-rust-800 border border-fiery-amber-300 text-[10px] uppercase font-bold tracking-widest">
            ZERO HARDWARE RISK
          </span>
        )}
      </div>
    </div>
  );
};
