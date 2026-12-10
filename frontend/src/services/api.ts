import { 
  AutoModeStatus, 
  ConfigData, 
  DestinationAutoStatus,
  LiveUltrasonicTelemetry,
  LiveVisionFrame,
  LogEntry, 
  NavigationData, 
  RobotStatus, 
  RoutePlan,
  SimulatedDestination,
  TelemetryData 
} from '../types';

// Support production backend URL or fallback to local development proxy
const rawBase = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const API_BASE = rawBase ? (rawBase.endsWith('/api') ? rawBase : `${rawBase}/api`) : '/api';

// Operator API Token Management (stored in sessionStorage/localStorage, never in VITE_* or code)
let operatorToken: string = (typeof window !== 'undefined' && (window.localStorage.getItem('spotmicro_operator_token') || window.sessionStorage.getItem('spotmicro_operator_token'))) || '';

export function setOperatorToken(token: string) {
  operatorToken = (token || '').trim();
  if (typeof window !== 'undefined') {
    if (operatorToken) {
      window.localStorage.setItem('spotmicro_operator_token', operatorToken);
    } else {
      window.localStorage.removeItem('spotmicro_operator_token');
      window.sessionStorage.removeItem('spotmicro_operator_token');
    }
  }
}

export function getOperatorToken(): string {
  return operatorToken;
}

export function getAuthHeaders(customHeaders: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...customHeaders };
  if (operatorToken) {
    headers['Authorization'] = `Bearer ${operatorToken}`;
  }
  return headers;
}

export async function fetchHealth(): Promise<{ status: string; mode: string }> {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) throw new Error('Health check failed');
  return res.json();
}

export async function fetchStatus(): Promise<RobotStatus> {
  const res = await fetch(`${API_BASE}/status`);
  if (!res.ok) throw new Error('Failed to fetch status');
  return res.json();
}

export async function fetchTelemetry(): Promise<TelemetryData> {
  const res = await fetch(`${API_BASE}/telemetry`);
  if (!res.ok) throw new Error('Failed to fetch telemetry');
  return res.json();
}

export async function fetchNavigation(): Promise<NavigationData> {
  const res = await fetch(`${API_BASE}/navigation`);
  if (!res.ok) throw new Error('Failed to fetch navigation');
  return res.json();
}

export async function fetchLiveVision(): Promise<LiveVisionFrame> {
  const res = await fetch(`${API_BASE}/vision/live`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch live vision frame');
  return res.json();
}

export async function fetchLiveUltrasonic(): Promise<LiveUltrasonicTelemetry> {
  const res = await fetch(`${API_BASE}/telemetry/live`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch live ultrasonic telemetry');
  return res.json();
}

export async function fetchConfig(): Promise<ConfigData> {
  const res = await fetch(`${API_BASE}/config`);
  if (!res.ok) throw new Error('Failed to fetch config');
  return res.json();
}

export async function fetchLogs(limit = 50): Promise<{ logs: LogEntry[]; total: number }> {
  const res = await fetch(`${API_BASE}/logs?limit=${limit}`);
  if (!res.ok) throw new Error('Failed to fetch logs');
  return res.json();
}

export async function sendCommand(command: string, duration = 1.0, speed = 1.0): Promise<{ status: string; message: string }> {
  const res = await fetch(`${API_BASE}/commands`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ command, duration, speed }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Command rejected');
  return data;
}

export async function triggerEmergencyStop(): Promise<{ status: string; message: string }> {
  const res = await fetch(`${API_BASE}/emergency-stop`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Emergency stop failed');
  return data;
}

export async function resetEmergencyStop(): Promise<{ status: string; message: string }> {
  const res = await fetch(`${API_BASE}/reset-emergency-stop`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Reset emergency stop failed');
  return data;
}

export async function setSimulationScenario(scenario: string): Promise<{ status: string }> {
  const res = await fetch(`${API_BASE}/simulation/scenario`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ scenario }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to apply scenario');
  return data;
}

export async function fetchAutoMode(): Promise<AutoModeStatus> {
  const res = await fetch(`${API_BASE}/auto-mode`);
  if (!res.ok) throw new Error('Failed to fetch auto mode status');
  return res.json();
}

export async function enableAutoMode(): Promise<AutoModeStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/auto-mode/enable`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Failed to enable auto mode');
  return data;
}

export async function disableAutoMode(): Promise<AutoModeStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/auto-mode/disable`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Failed to disable auto mode');
  return data;
}

export async function setAutoModeScenario(scenario: string): Promise<{ status: string; active_scenario: string }> {
  const res = await fetch(`${API_BASE}/auto-mode/scenario`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ scenario }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to set auto mode scenario');
  return data;
}

export async function fetchDestinations(): Promise<{ destinations: SimulatedDestination[] }> {
  const res = await fetch(`${API_BASE}/destinations`);
  if (!res.ok) throw new Error('Failed to fetch destinations list');
  return res.json();
}

export async function fetchDestinationAuto(): Promise<DestinationAutoStatus> {
  const res = await fetch(`${API_BASE}/destination-auto`);
  if (!res.ok) throw new Error('Failed to fetch destination auto status');
  return res.json();
}

export async function enableDestinationAuto(): Promise<DestinationAutoStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/destination-auto/enable`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Failed to enable destination auto');
  return data;
}

export async function disableDestinationAuto(): Promise<DestinationAutoStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/destination-auto/disable`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Failed to disable destination auto');
  return data;
}

export async function selectDestination(destination_id: string, plan_route = true): Promise<DestinationAutoStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/destination-auto/destination`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ destination_id, plan_route }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to select destination');
  return data;
}

export async function setDestinationCoordinates(
  x: number,
  y: number,
  name?: string,
  plan_route = false
): Promise<DestinationAutoStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/destination-auto/destination`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ x, y, name, plan_route }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to set destination coordinates');
  return data;
}

export async function clearDestination(): Promise<DestinationAutoStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/destination-auto/clear`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || data.reason || 'Failed to clear destination');
  return data;
}

export async function fetchDestinationRoute(): Promise<{
  status: string;
  route: RoutePlan | null;
  destination: SimulatedDestination | null;
  current_position: any;
  distance_remaining: number;
  total_distance: number;
}> {
  const res = await fetch(`${API_BASE}/destination-auto/route`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to fetch destination route');
  return data;
}

export async function startDestinationNavigation(): Promise<DestinationAutoStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/destination-auto/start`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Failed to start destination navigation');
  return data;
}

export async function stopDestinationNavigation(): Promise<DestinationAutoStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/destination-auto/stop`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Failed to stop destination navigation');
  return data;
}

export async function setDestinationAutoScenario(scenario: string): Promise<DestinationAutoStatus & { message: string; active_scenario: string }> {
  const res = await fetch(`${API_BASE}/destination-auto/scenario`, {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ scenario }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to set destination scenario');
  return data;
}
