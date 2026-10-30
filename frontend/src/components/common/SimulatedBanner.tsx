import React from 'react';
import { AlertTriangle, Cpu } from 'lucide-react';

interface SimulatedBannerProps {
  className?: string;
  compact?: boolean;
}

export const SimulatedBanner: React.FC<SimulatedBannerProps> = ({
  className = '',
  compact = false,
}) => {
  if (compact) {
    return (
      <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-fiery-amber-50 border border-fiery-amber-300 text-fiery-rust-700 text-xs font-mono font-medium tracking-wide ${className}`}>
        <AlertTriangle className="w-3.5 h-3.5 text-fiery-rust" />
        <span>SIMULATED / DEMO DATA</span>
      </div>
    );
  }

  return (
    <div className={`flex items-center justify-between px-4 py-2.5 rounded-lg bg-fiery-amber-50/70 border border-fiery-amber-200/90 text-slate-700 text-xs font-mono shadow-xs ${className}`}>
      <div className="flex items-center gap-2.5">
        <Cpu className="w-4 h-4 text-fiery-rust flex-shrink-0 animate-pulse" />
        <div>
          <span className="font-bold text-fiery-rust-700 mr-2 uppercase tracking-wider">
            [SIMULATION MODE ACTIVE]
          </span>
          <span className="text-slate-600">
            Hardware drivers (PCA9685/Servos/Sensors) are safely decoupled. All telemetry & movement displayed is simulated.
          </span>
        </div>
      </div>
      <div className="flex-shrink-0 ml-4 hidden md:block">
        <span className="px-2 py-0.5 rounded bg-fiery-amber-100 text-fiery-rust-800 border border-fiery-amber-300 text-[10px] uppercase font-bold tracking-widest">
          ZERO HARDWARE RISK
        </span>
      </div>
    </div>
  );
};
