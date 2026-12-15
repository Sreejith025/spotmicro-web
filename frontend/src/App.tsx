import React, { useEffect, useState } from 'react';
import { 
  AutoModeStatus,
  ConfigData, 
  DestinationAutoStatus,
  LiveUltrasonicTelemetry,
  LiveVisionFrame,
  LogEntry, 
  NavigationData, 
  RobotStatus, 
  TabType, 
  TelemetryData 
} from './types';
import { 
  fetchAutoMode,
  fetchConfig, 
  fetchDestinationAuto,
  fetchLiveUltrasonic,
  fetchLiveVision,
  fetchLogs, 
  fetchNavigation, 
  fetchStatus, 
  fetchTelemetry, 
  getOperatorToken,
  resetEmergencyStop, 
  triggerEmergencyStop 
} from './services/api';
import { socketService } from './services/socket';
import { FloatingNav } from './components/layout/FloatingNav';
import { BottomNav } from './components/layout/BottomNav';
import { OverviewPage } from './pages/OverviewPage';
import { ManualControlPage } from './pages/ManualControlPage';
import { FullAutomationPage } from './pages/FullAutomationPage';
import { AIVisionPage } from './pages/AIVisionPage';
import { SensorsTelemetryPage } from './pages/SensorsTelemetryPage';
import { NavigationLogsPage } from './pages/NavigationLogsPage';
import { SettingsPage } from './pages/SettingsPage';

const VALID_TABS: ReadonlySet<TabType> = new Set([
  'overview',
  'control',
  'automation',
  'vision',
  'sensors',
  'logs',
  'settings',
]);

function resolveTabFromLocation(): TabType {
  if (typeof window === 'undefined') return 'overview';
  const hashSlug = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (VALID_TABS.has(hashSlug as TabType)) return hashSlug as TabType;
  const pathSlug = window.location.pathname.replace(/^\/+|\/+$/g, '').trim().toLowerCase();
  if (VALID_TABS.has(pathSlug as TabType)) return pathSlug as TabType;
  return 'overview';
}

export function App() {
  const [activeTab, setActiveTabState] = useState<TabType>(() => resolveTabFromLocation());

  const setActiveTab = (tab: TabType) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      const nextHash = `#/${tab}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
      }
    }
  };

  useEffect(() => {
    const onHashChange = () => {
      setActiveTabState(resolveTabFromLocation());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const [status, setStatus] = useState<RobotStatus | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [navigation, setNavigation] = useState<NavigationData | null>(null);
  const [visionFrame, setVisionFrame] = useState<LiveVisionFrame | null>(null);
  const [liveUltrasonic, setLiveUltrasonic] = useState<LiveUltrasonicTelemetry | null>(null);
  const [config, setConfig] = useState<ConfigData | null>(null);
  const [autoMode, setAutoMode] = useState<AutoModeStatus | null>(null);
  const [destinationAuto, setDestinationAuto] = useState<DestinationAutoStatus | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);
  const [initialLoading, setInitialLoading] = useState<boolean>(true);

  // Initial data loading
  const loadInitialData = async () => {
    try {
      const [st, tel, nav, vf, lu, cfg, lg, am, da] = await Promise.all([
        fetchStatus().catch(() => null),
        fetchTelemetry().catch(() => null),
        fetchNavigation().catch(() => null),
        getOperatorToken() ? fetchLiveVision().catch(() => null) : Promise.resolve(null),
        getOperatorToken() ? fetchLiveUltrasonic().catch(() => null) : Promise.resolve(null),
        fetchConfig().catch(() => null),
        fetchLogs(50).catch(() => ({ logs: [], total: 0 })),
        fetchAutoMode().catch(() => null),
        fetchDestinationAuto().catch(() => null),
      ]);

      if (st) setStatus(st);
      if (tel) setTelemetry(tel);
      if (nav) setNavigation(nav);
      if (vf) setVisionFrame({ ...vf, receivedAtMs: Date.now() });
      if (lu) setLiveUltrasonic({ ...lu, receivedAtMs: Date.now() });
      if (cfg) setConfig(cfg);
      if (lg) setLogs(lg.logs);
      if (am) setAutoMode(am);
      if (da) setDestinationAuto(da);
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    loadInitialData();

    // Start Socket.IO real-time stream
    socketService.connect();

    const unsubConn = socketService.on('connection_change', (conn: boolean) => {
      setSocketConnected(conn);
      if (!conn) {
        setVisionFrame((prev) =>
          prev
            ? { ...prev, camera_live: false, camera_online: false, simulated: true, frame_b64: null }
            : null
        );
        setLiveUltrasonic((prev) =>
          prev
            ? {
                ...prev,
                connected: false,
                online: false,
                stale: true,
                simulated: true,
                status: 'DISCONNECTED',
                front_distance_cm: null,
                rear_distance_cm: null,
                left_distance_cm: null,
                right_distance_cm: null,
              }
            : null
        );
      }
    });

    const unsubStatus = socketService.on('status_update', (st: RobotStatus) => {
      setStatus(st);
    });

    const unsubTelemetry = socketService.on('telemetry_update', (tel: TelemetryData) => {
      setTelemetry(tel);
    });

    const unsubNav = socketService.on('navigation_update', (nav: NavigationData) => {
      setNavigation(nav);
    });

    const unsubVision = socketService.on('vision_frame_update', (vf: LiveVisionFrame) => {
      setVisionFrame({ ...vf, receivedAtMs: Date.now() });
    });

    const unsubUltrasonic = socketService.on('ultrasonic_telemetry_update', (lu: LiveUltrasonicTelemetry) => {
      setLiveUltrasonic({ ...lu, receivedAtMs: Date.now() });
    });

    const unsubEStop = socketService.on('emergency_stop_triggered', () => {
      loadInitialData();
    });

    const unsubEStopReset = socketService.on('emergency_stop_reset', () => {
      loadInitialData();
    });

    const unsubCmd = socketService.on('command_executed', () => {
      fetchLogs(50).then((res) => setLogs(res.logs)).catch(() => {});
    });

    const unsubAuto = socketService.on('auto_mode_update', (am: AutoModeStatus) => {
      setAutoMode(am);
    });

    const unsubDestAuto = socketService.on('destination_auto_update', (da: DestinationAutoStatus) => {
      setDestinationAuto(da);
    });

    // Periodic polling fallback in case WebSocket drops
    const pollInterval = setInterval(() => {
      if (!socketService.connected) {
        loadInitialData();
      }
    }, 3000);

    return () => {
      unsubConn();
      unsubStatus();
      unsubTelemetry();
      unsubNav();
      unsubVision();
      unsubUltrasonic();
      unsubEStop();
      unsubEStopReset();
      unsubCmd();
      unsubAuto();
      unsubDestAuto();
      clearInterval(pollInterval);
      socketService.disconnect();
    };
  }, []);

  const handleEmergencyStop = async () => {
    try {
      await triggerEmergencyStop();
      loadInitialData();
    } catch (err: any) {
      alert(`Emergency Stop failed: ${err.message}`);
    }
  };

  const handleResetEmergencyStop = async () => {
    try {
      await resetEmergencyStop();
      loadInitialData();
    } catch (err: any) {
      alert(`Reset Emergency Stop failed: ${err.message}`);
    }
  };

  const refreshLogs = async () => {
    try {
      const res = await fetchLogs(50);
      setLogs(res.logs);
    } catch (err) {
      console.error('Failed to refresh logs:', err);
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-800 flex flex-col bg-grid-pattern">
      {/* Floating Glassmorphic Pill Navigation Bar */}
      <FloatingNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        status={status}
        socketConnected={socketConnected}
        onEmergencyStop={handleEmergencyStop}
        onResetEmergencyStop={handleResetEmergencyStop}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        <main className="flex-1 px-4 sm:px-6 lg:px-8 pt-20 sm:pt-24 pb-32 lg:pb-10 max-w-7xl w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewPage
              status={status}
              telemetry={telemetry}
              liveUltrasonic={liveUltrasonic}
              navigation={navigation}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'control' && (
            <ManualControlPage
              status={status}
              autoMode={autoMode}
              destinationAuto={destinationAuto}
              visionFrame={visionFrame}
              socketConnected={socketConnected}
              onRefreshStatus={loadInitialData}
              onEmergencyStop={handleEmergencyStop}
              onResetEmergencyStop={handleResetEmergencyStop}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'automation' && (
            <FullAutomationPage
              status={status}
              telemetry={telemetry}
              navigation={navigation}
              visionFrame={visionFrame}
              liveUltrasonic={liveUltrasonic}
              autoMode={autoMode}
              destinationAuto={destinationAuto}
              onRefreshStatus={loadInitialData}
              onRefreshAutoMode={loadInitialData}
              onRefreshDestinationAuto={loadInitialData}
              onEmergencyStop={handleEmergencyStop}
              onResetEmergencyStop={handleResetEmergencyStop}
            />
          )}

          {activeTab === 'vision' && (
            <AIVisionPage
              navigation={navigation}
              autoMode={autoMode}
              destinationAuto={destinationAuto}
              status={status}
              visionFrame={visionFrame}
            />
          )}

          {activeTab === 'sensors' && (
            <SensorsTelemetryPage
              telemetry={telemetry}
              liveUltrasonic={liveUltrasonic}
              status={status}
            />
          )}

          {activeTab === 'logs' && (
            <NavigationLogsPage
              logs={logs}
              onRefreshLogs={refreshLogs}
              status={status}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPage
              status={status}
              config={config}
              onRefreshAll={loadInitialData}
            />
          )}
        </main>

        {/* Mobile Floating Bottom Navigation Bar */}
        <BottomNav
          activeTab={activeTab}
          onTabChange={setActiveTab}
          status={status}
          onRefreshStatus={loadInitialData}
        />
      </div>
    </div>
  );
}
export default App;
