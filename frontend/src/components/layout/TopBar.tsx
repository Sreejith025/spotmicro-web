import React from 'react';
import { 
  Battery, 
  BatteryCharging, 
  BatteryWarning, 
  Cpu, 
  Menu, 
  PowerOff, 
  ShieldAlert, 
  Wifi, 
  WifiOff 
} from 'lucide-react';
import { getDashboardModeInfo, RobotStatus } from '../../types';
import { Badge } from '../common/Badge';

interface TopBarProps {
  status: RobotStatus | null;
  socketConnected: boolean;
  onEmergencyStop: () => void;
  onResetEmergencyStop: () => void;
  onToggleMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  status,
  socketConnected,
  onEmergencyStop,
  onResetEmergencyStop,
  onToggleMobileMenu,
}) => {
  const { hardwareActive, emergencyStop: isEmergency, modeBadge } = getDashboardModeInfo(status);
  const batteryPct = status?.battery?.percentage ?? 85;
  const batteryVoltage = status?.battery?.voltage ?? 7.8;

  const getBatteryIcon = () => {
    if (batteryPct <= 20) return <BatteryWarning className="w-4 h-4 text-fiery-crimson animate-pulse" />;
    if (batteryPct <= 50) return <Battery className="w-4 h-4 text-fiery-amber" />;
    return <Battery className="w-4 h-4 text-fiery-teal" />;
  };

  return (
    <header className="h-16 border-b border-slate-200 bg-white/95 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30 shadow-xs">
      {/* Left: Mobile Menu Toggle & System Identifier */}
      <div className="flex items-center gap-3">
        <button
          onClick={onToggleMobileMenu}
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
          aria-label="Open Navigation Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2.5">
          <div className="w-2.5 h-2.5 rounded-full bg-fiery-teal animate-pulse" />
          <span className="font-mono font-bold text-slate-800 tracking-wider text-sm hidden sm:inline">
            SPOTMICRO // TELEMETRY
          </span>
          <Badge variant={hardwareActive ? 'green' : 'amber'} className="text-[10px]">
            {modeBadge}
          </Badge>
          {isEmergency && (
            <Badge variant="crimson" pulse className="text-[10px]">
              ESTOP STOPPED
            </Badge>
          )}
        </div>
      </div>

      {/* Center: Live Posture & Command Status */}
      <div className="hidden md:flex items-center gap-3">
        <div className="px-3 py-1 rounded-md bg-slate-50 border border-slate-200 flex items-center gap-2 shadow-2xs">
          <span className="text-[11px] font-mono text-slate-500">POSTURE:</span>
          <span className="text-xs font-mono font-bold text-fiery-teal uppercase">
            {status?.current_posture ?? 'STAND'}
          </span>
        </div>

        <div className="px-3 py-1 rounded-md bg-slate-50 border border-slate-200 flex items-center gap-2 shadow-2xs">
          <span className="text-[11px] font-mono text-slate-500">COMMAND:</span>
          <span className="text-xs font-mono font-bold text-fiery-rust uppercase">
            {status?.last_command ?? 'STOP'}
          </span>
        </div>
      </div>

      {/* Right: Telemetry Indicators & Emergency Stop */}
      <div className="flex items-center gap-3 sm:gap-4">
        {/* Battery Indicator */}
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 font-mono text-xs text-slate-700 shadow-2xs">
          {getBatteryIcon()}
          <span className="font-semibold">{batteryPct}%</span>
          <span className="text-[10px] text-slate-500 hidden sm:inline">({batteryVoltage}V)</span>
        </div>

        {/* WebSocket Connection Status */}
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 font-mono text-xs text-slate-700 shadow-2xs">
          {socketConnected ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-fiery-teal" />
              <span className="text-fiery-teal font-semibold hidden sm:inline text-[11px]">ONLINE</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-fiery-crimson" />
              <span className="text-fiery-crimson font-semibold hidden sm:inline text-[11px]">OFFLINE</span>
            </>
          )}
        </div>

        {/* Emergency Stop Button */}
        {isEmergency ? (
          <button
            onClick={onResetEmergencyStop}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-fiery-amber hover:bg-fiery-amber-600 text-white font-mono font-bold text-xs uppercase tracking-wider transition shadow-sm animate-pulse"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>RESET ESTOP</span>
          </button>
        ) : (
          <button
            onClick={onEmergencyStop}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-fiery-crimson hover:bg-fiery-crimson-600 text-white font-mono font-bold text-xs uppercase tracking-wider transition shadow-sm hover:shadow-md"
          >
            <PowerOff className="w-4 h-4" />
            <span>E-STOP</span>
          </button>
        )}
      </div>
    </header>
  );
};
