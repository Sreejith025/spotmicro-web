import { AutoModeStatus, ConfigData, LogEntry, NavigationData, RobotStatus, TelemetryData } from '../types';

// Support production backend URL or fallback to local development proxy
const rawBase = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const API_BASE = rawBase ? (rawBase.endsWith('/api') ? rawBase : `${rawBase}/api`) : '/api';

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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command, duration, speed }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Command rejected');
  return data;
}

export async function triggerEmergencyStop(): Promise<{ status: string; message: string }> {
  const res = await fetch(`${API_BASE}/emergency-stop`, { method: 'POST' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Emergency stop failed');
  return data;
}

export async function resetEmergencyStop(): Promise<{ status: string; message: string }> {
  const res = await fetch(`${API_BASE}/reset-emergency-stop`, { method: 'POST' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Reset emergency stop failed');
  return data;
}

export async function setSimulationScenario(scenario: string): Promise<{ status: string }> {
  const res = await fetch(`${API_BASE}/simulation/scenario`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Failed to enable auto mode');
  return data;
}

export async function disableAutoMode(): Promise<AutoModeStatus & { message: string }> {
  const res = await fetch(`${API_BASE}/auto-mode/disable`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.reason || data.error || 'Failed to disable auto mode');
  return data;
}

export async function setAutoModeScenario(scenario: string): Promise<{ status: string; active_scenario: string }> {
  const res = await fetch(`${API_BASE}/auto-mode/scenario`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to set auto mode scenario');
  return data;
}
