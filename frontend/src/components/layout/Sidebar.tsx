import React from 'react';
import { 
  Activity, 
  Camera, 
  Gamepad2, 
  LayoutDashboard, 
  ScrollText, 
  Settings, 
  ShieldCheck, 
  X 
} from 'lucide-react';
import { getDashboardModeInfo, RobotStatus, TabType } from '../../types';

interface SidebarProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  status?: RobotStatus | null;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onTabChange,
  mobileOpen,
  onCloseMobile,
  status = null,
}) => {
  const { hardwareActive, emergencyStop } = getDashboardModeInfo(status);
  const navItems = [
    { id: 'overview' as TabType, label: 'Overview', icon: LayoutDashboard },
    { id: 'control' as TabType, label: 'Manual Control', icon: Gamepad2 },
    { id: 'vision' as TabType, label: 'AI Vision', icon: Camera },
    { id: 'sensors' as TabType, label: 'Sensors & IMU', icon: Activity },
    { id: 'logs' as TabType, label: 'Navigation Logs', icon: ScrollText },
    { id: 'settings' as TabType, label: 'Settings', icon: Settings },
  ];

  const handleNavClick = (tab: TabType) => {
    onTabChange(tab);
    onCloseMobile();
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed lg:sticky top-0 left-0 h-screen w-64 bg-white border-r border-slate-200 z-50 flex flex-col justify-between transition-transform duration-300 shadow-xs ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div>
          {/* Brand Header */}
          <div className="h-16 px-6 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-fiery-plum via-fiery-crimson to-fiery-teal flex items-center justify-center font-bold text-white font-mono shadow-sm">
                SM
              </div>
              <div>
                <h1 className="font-mono font-bold text-sm text-slate-900 tracking-wider">
                  SPOTMICRO
                </h1>
                <p className="text-[10px] text-fiery-rust font-mono tracking-widest uppercase font-semibold">
                  Robotics Hub
                </p>
              </div>
            </div>

            <button
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 rounded text-slate-400 hover:text-slate-800 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Links */}
          <nav className="p-4 space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-fiery-teal-50 text-fiery-teal-800 border border-fiery-teal-200 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-fiery-teal' : 'text-slate-400'}`} />
                  <span className="font-mono tracking-wide">{item.label}</span>
                  {isActive && (
                    <div className="ml-auto w-1.5 h-1.5 rounded-full bg-fiery-rust shadow-sm" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Safety & Architecture Lock Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/70">
          <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-1.5 shadow-xs">
            <div className="flex items-center gap-2 text-fiery-teal font-mono font-bold text-xs">
              <ShieldCheck className="w-4 h-4 text-fiery-teal" />
              <span>SAFETY INTERLOCK</span>
            </div>
            <p className="text-[11px] text-slate-500 leading-tight">
              {emergencyStop
                ? 'Emergency Stop engaged. Physical actuators halted in SAFE_IDLE / STOP.'
                : hardwareActive
                  ? 'Pi 5 Robot Agent connected & ready. LocalSafetyAuthority & Watchdog active.'
                  : status?.robot_connected
                    ? 'Pi 5 Robot Agent connected (hardware inactive). Operating in safe simulation mode.'
                    : 'Hardware servos & PCA9685 disconnected. Pure software simulation mode.'}
            </p>
          </div>
        </div>
      </aside>
    </>
  );
};
