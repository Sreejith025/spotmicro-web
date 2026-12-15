import React from 'react';
import {
  Activity,
  Bot,
  Camera,
  Gamepad2,
  LayoutDashboard,
  PowerOff,
  ScrollText,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import { getDashboardModeInfo, RobotStatus, TabType } from '../../types';

interface FloatingNavProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  status: RobotStatus | null;
  socketConnected: boolean;
  onEmergencyStop: () => void;
  onResetEmergencyStop: () => void;
}

const NAV_ITEMS: Array<{
  id: TabType;
  label: string;
  compactLabel: string;
  fullLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', compactLabel: 'Overview', fullLabel: 'System Overview', icon: LayoutDashboard },
  { id: 'control', label: 'Control', compactLabel: 'Control', fullLabel: 'Manual Control & Live Camera', icon: Gamepad2 },
  { id: 'automation', label: 'Full Automation', compactLabel: 'Full Auto', fullLabel: 'Full Automation', icon: Bot },
  { id: 'vision', label: 'AI Vision', compactLabel: 'Vision', fullLabel: 'AI Vision', icon: Camera },
  { id: 'sensors', label: 'Sensors', compactLabel: 'Sensors', fullLabel: 'Sensors & IMU', icon: Activity },
  { id: 'logs', label: 'Logs', compactLabel: 'Logs', fullLabel: 'Navigation Logs', icon: ScrollText },
  { id: 'settings', label: 'Settings', compactLabel: 'Settings', fullLabel: 'Settings', icon: Settings },
];

export const FloatingNav: React.FC<FloatingNavProps> = ({
  activeTab,
  onTabChange,
  status,
  socketConnected,
  onEmergencyStop,
  onResetEmergencyStop,
}) => {
  const { hardwareActive, emergencyStop: isEmergency, modeBadge } = getDashboardModeInfo(status);
  const posture = status?.current_posture ?? 'stand';
  const lastCommand = status?.last_command ?? 'STOP';

  return (
    <div className="fixed top-3 sm:top-4 inset-x-0 z-40 px-3 sm:px-6 pointer-events-none">
      <header
        className="pointer-events-auto max-w-7xl mx-auto rounded-full px-2.5 sm:px-3.5 py-1.5 flex items-center justify-between gap-2 glass-pill-nav transition-all duration-300"
        role="banner"
      >
        {/* Brand Mark */}
        <button
          type="button"
          onClick={() => onTabChange('overview')}
          className="flex items-center gap-2.5 pl-1 pr-2 py-0.5 rounded-full hover:bg-slate-900/[0.04] transition-colors shrink-0"
          aria-label="SpotMicro Home"
        >
          <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-fiery-plum via-fiery-crimson to-fiery-teal flex items-center justify-center font-bold text-white text-xs font-mono shadow-sm ring-1 ring-white/70">
            SM
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono font-bold text-sm text-slate-900 tracking-wider">
              SPOTMICRO
            </span>
            <span
              className={`lg:hidden inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider ${
                isEmergency
                  ? 'bg-fiery-crimson-100 text-fiery-crimson-700'
                  : hardwareActive
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-fiery-amber-100 text-fiery-rust-700'
              }`}
            >
              {isEmergency ? 'ESTOP' : modeBadge}
            </span>
          </div>
        </button>

        {/* Center Navigation Links (Desktop) */}
        <nav
          className="hidden lg:flex items-center gap-0.5 xl:gap-1"
          aria-label="Primary Navigation"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                title={item.fullLabel}
                aria-current={isActive ? 'page' : undefined}
                className={`px-2.5 xl:px-3.5 py-1.5 rounded-full text-[11px] xl:text-xs font-mono tracking-wide flex items-center gap-1.5 transition-all duration-200 whitespace-nowrap ${
                  isActive
                    ? 'bg-fiery-teal-50/95 text-fiery-teal-800 font-semibold ring-1 ring-fiery-teal/25 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-900/[0.05]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 transition-colors ${
                    isActive ? 'text-fiery-teal' : 'text-slate-400'
                  }`}
                />
                <span className="xl:hidden">{item.compactLabel}</span>
                <span className="hidden xl:inline">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Telemetry Status & Emergency Stop CTA */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Compact Connection & Mode Status Pill */}
          <div
            className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/[0.04] border border-slate-900/[0.06] font-mono text-[11px] text-slate-700"
            title={`Mode: ${modeBadge} | Socket: ${socketConnected ? 'ONLINE' : 'OFFLINE'} | Posture: ${posture.toUpperCase()} | Command: ${lastCommand.toUpperCase()}`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isEmergency
                  ? 'bg-fiery-crimson animate-ping'
                  : socketConnected
                    ? hardwareActive
                      ? 'bg-emerald-500'
                      : 'bg-fiery-teal animate-pulse'
                    : 'bg-fiery-crimson'
              }`}
            />
            <span
              className={`font-semibold tracking-tight ${
                !socketConnected
                  ? 'text-fiery-crimson'
                  : hardwareActive
                    ? 'text-emerald-700'
                    : 'text-fiery-teal'
              }`}
            >
              {socketConnected ? (hardwareActive ? 'LIVE' : 'SIM') : 'OFFLINE'}
            </span>
          </div>

          {/* Primary Pill CTA: E-STOP / RESET ESTOP */}
          {isEmergency ? (
            <button
              type="button"
              onClick={onResetEmergencyStop}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-fiery-amber hover:bg-fiery-amber-600 text-white font-mono font-bold text-xs uppercase tracking-wider transition-all shadow-sm hover:shadow-md active:scale-95 animate-pulse"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>RESET</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onEmergencyStop}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-fiery-crimson hover:bg-fiery-crimson-600 text-white font-mono font-bold text-xs uppercase tracking-wider transition-all shadow-sm hover:shadow-md active:scale-95"
            >
              <PowerOff className="w-3.5 h-3.5" />
              <span>E-STOP</span>
            </button>
          )}
        </div>
      </header>
    </div>
  );
};
