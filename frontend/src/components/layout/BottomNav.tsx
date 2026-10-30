import React, { useState } from 'react';
import { 
  Activity, 
  Camera, 
  Check, 
  Gamepad2, 
  LayoutDashboard, 
  Plus, 
  PowerOff, 
  ScrollText, 
  Settings, 
  Square, 
  X, 
  Zap 
} from 'lucide-react';
import { RobotStatus, TabType } from '../../types';
import { sendCommand, triggerEmergencyStop } from '../../services/api';

interface BottomNavProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  status: RobotStatus | null;
  onRefreshStatus?: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onTabChange,
  status,
  onRefreshStatus,
}) => {
  const [showQuickActionModal, setShowQuickActionModal] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const navItems = [
    { id: 'overview' as TabType, label: 'Home', icon: LayoutDashboard },
    { id: 'control' as TabType, label: 'Control', icon: Gamepad2 },
    { id: 'vision' as TabType, label: 'Vision', icon: Camera },
    { id: 'sensors' as TabType, label: 'Sensors', icon: Activity },
    { id: 'logs' as TabType, label: 'Logs', icon: ScrollText },
    { id: 'settings' as TabType, label: 'Settings', icon: Settings },
  ];

  const handleQuickCommand = async (cmd: string) => {
    try {
      if (cmd === 'estop') {
        await triggerEmergencyStop();
        setActionFeedback('E-Stop Triggered');
      } else {
        await sendCommand(cmd, 1.0, 1.0);
        setActionFeedback(`Executed ${cmd.toUpperCase()}`);
      }
      onRefreshStatus?.();
      setTimeout(() => {
        setActionFeedback(null);
        setShowQuickActionModal(false);
      }, 900);
    } catch (err: any) {
      setActionFeedback(err.message || 'Command Failed');
      setTimeout(() => setActionFeedback(null), 1500);
    }
  };

  return (
    <>
      {/* Mobile Floating Quick Action Pill + Bottom Nav Bar Container */}
      <div className="fixed bottom-3 inset-x-3 max-w-md mx-auto z-40 lg:hidden pointer-events-none select-none">
        {/* Floating "+ Action" Pill (Styled like "+ Create" pill in screenshot) */}
        <div className="flex justify-center mb-2.5 pointer-events-auto">
          <button
            onClick={() => setShowQuickActionModal(!showQuickActionModal)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-fiery-amber-50 hover:bg-fiery-amber-100 text-fiery-rust-700 border border-fiery-amber-300 font-mono text-xs font-bold shadow-md hover:shadow-lg transition-all duration-200 active:scale-95"
            aria-label="Quick Action"
          >
            <Plus className={`w-4 h-4 text-fiery-rust transition-transform duration-200 ${showQuickActionModal ? 'rotate-45' : ''}`} />
            <span>Quick Action</span>
          </button>
        </div>

        {/* Floating Pill Dock Navigation Bar */}
        <nav
          className="pointer-events-auto bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-[0_8px_30px_rgba(0,0,0,0.12)] rounded-3xl px-2 py-1.5 flex items-center justify-between"
          role="navigation"
          aria-label="Mobile Bottom Navigation"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`flex-1 min-w-0 flex flex-col items-center justify-center transition-all duration-200 relative ${
                  isActive
                    ? 'py-1 px-1 bg-fiery-teal-50 border border-fiery-teal-200/80 rounded-2xl shadow-2xs'
                    : 'py-1 px-1 text-slate-500 hover:text-slate-800'
                }`}
                aria-label={item.label}
              >
                {/* Icon Container: In active state, renders inside a circular filled badge like the screenshot */}
                {isActive ? (
                  <div className="w-7 h-7 rounded-full bg-fiery-teal text-white flex items-center justify-center shadow-xs mb-0.5">
                    <Icon className="w-4 h-4 text-white" />
                  </div>
                ) : (
                  <div className="w-7 h-7 flex items-center justify-center mb-0.5">
                    <Icon className="w-5 h-5 text-slate-400" />
                  </div>
                )}

                {/* Tab Label */}
                <span
                  className={`text-[10px] tracking-tight font-mono truncate max-w-full leading-tight ${
                    isActive ? 'font-bold text-fiery-teal' : 'font-medium text-slate-500'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Quick Action Modal Sheet for Mobile */}
      {showQuickActionModal && (
        <div 
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-50 flex items-end sm:items-center justify-center p-3 lg:hidden"
          onClick={() => setShowQuickActionModal(false)}
        >
          <div 
            className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 shadow-2xl p-5 space-y-4 mb-2 sm:mb-0 transition-transform"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-fiery-teal animate-pulse" />
                <h3 className="font-mono font-bold text-sm text-slate-800 tracking-wider">
                  SPOTMICRO QUICK ACTIONS
                </h3>
              </div>
              <button
                onClick={() => setShowQuickActionModal(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {actionFeedback && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-bold text-center flex items-center justify-center gap-1.5 animate-fade-in">
                <Check className="w-4 h-4 text-emerald-600" />
                <span>{actionFeedback}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
              <button
                onClick={() => handleQuickCommand('stand')}
                className="py-3 px-3 rounded-2xl bg-fiery-teal-50 hover:bg-fiery-teal-100 border border-fiery-teal-200 text-fiery-teal font-bold flex flex-col items-center justify-center gap-1 shadow-xs active:scale-95 transition"
              >
                <Zap className="w-4 h-4" />
                <span>STAND UP</span>
              </button>

              <button
                onClick={() => handleQuickCommand('sit')}
                className="py-3 px-3 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold flex flex-col items-center justify-center gap-1 shadow-xs active:scale-95 transition"
              >
                <Activity className="w-4 h-4 text-slate-500" />
                <span>SIT DOWN</span>
              </button>

              <button
                onClick={() => handleQuickCommand('forward')}
                className="py-3 px-3 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold flex flex-col items-center justify-center gap-1 shadow-xs active:scale-95 transition"
              >
                <Gamepad2 className="w-4 h-4 text-slate-500" />
                <span>WALK STEP</span>
              </button>

              <button
                onClick={() => handleQuickCommand('stop')}
                className="py-3 px-3 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-fiery-rust font-bold flex flex-col items-center justify-center gap-1 shadow-xs active:scale-95 transition"
              >
                <Square className="w-4 h-4" />
                <span>STOP</span>
              </button>
            </div>

            <button
              onClick={() => handleQuickCommand('estop')}
              className="w-full py-3 rounded-2xl bg-fiery-crimson hover:bg-fiery-crimson-600 text-white font-mono font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition active:scale-95"
            >
              <PowerOff className="w-4 h-4" />
              <span>EMERGENCY STOP</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
};
