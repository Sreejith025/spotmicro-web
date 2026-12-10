import { io, Socket } from 'socket.io-client';
import { getOperatorToken } from './api';

function getSocketUrl(): string | undefined {
  const wsEnv = (import.meta.env.VITE_WS_URL || '').trim();
  if (wsEnv) return wsEnv.replace(/\/+$/, '');

  const apiEnv = (import.meta.env.VITE_API_URL || '').trim();
  if (apiEnv) {
    const stripped = apiEnv.replace(/\/+$/, '');
    return stripped.endsWith('/api') ? stripped.slice(0, -4) : stripped;
  }

  // Undefined defaults to window origin (uses Vite dev proxy to backend)
  return undefined;
}

class SocketService {
  private socket: Socket | null = null;
  private isConnected = false;
  private listeners: Map<string, Set<(data: any) => void>> = new Map();

  connect() {
    if (this.socket && this.socket.connected) return;

    const socketUrl = getSocketUrl();

    // Attach operator auth token if present
    const token = getOperatorToken();
    const authPayload = token ? { token } : undefined;

    // Use explicit backend WebSocket host in production, or fallback to local proxy
    this.socket = socketUrl
      ? io(socketUrl, {
          transports: ['websocket', 'polling'],
          reconnectionAttempts: 10,
          reconnectionDelay: 1000,
          auth: authPayload,
        })
      : io({
          transports: ['websocket', 'polling'],
          reconnectionAttempts: 10,
          reconnectionDelay: 1000,
          auth: authPayload,
        });

    this.socket.on('connect', () => {
      this.isConnected = true;
      this.emitLocal('connection_change', true);
    });

    this.socket.on('disconnect', () => {
      this.isConnected = false;
      this.emitLocal('connection_change', false);
    });

    this.socket.on('status_update', (data) => {
      this.emitLocal('status_update', data);
    });

    this.socket.on('telemetry_update', (data) => {
      this.emitLocal('telemetry_update', data);
    });

    this.socket.on('navigation_update', (data) => {
      this.emitLocal('navigation_update', data);
    });

    this.socket.on('vision_frame_update', (data) => {
      this.emitLocal('vision_frame_update', data);
    });

    this.socket.on('ultrasonic_telemetry_update', (data) => {
      this.emitLocal('ultrasonic_telemetry_update', data);
    });

    this.socket.on('emergency_stop_triggered', (data) => {
      this.emitLocal('emergency_stop_triggered', data);
    });

    this.socket.on('emergency_stop_reset', (data) => {
      this.emitLocal('emergency_stop_reset', data);
    });

    this.socket.on('command_executed', (data) => {
      this.emitLocal('command_executed', data);
    });

    this.socket.on('auto_mode_update', (data) => {
      this.emitLocal('auto_mode_update', data);
    });

    this.socket.on('destination_auto_update', (data) => {
      this.emitLocal('destination_auto_update', data);
    });
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.isConnected = false;
    }
  }

  updateAuth(token: string) {
    if (this.socket) {
      (this.socket as any).auth = token ? { token } : undefined;
      this.socket.disconnect().connect();
    }
  }

  on(event: string, callback: (data: any) => void) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);

    return () => {
      this.listeners.get(event)?.delete(callback);
    };
  }

  private emitLocal(event: string, data: any) {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      callbacks.forEach((cb) => {
        try {
          cb(data);
        } catch (err) {
          console.error(`Socket event callback error (${event}):`, err);
        }
      });
    }
  }

  get connected(): boolean {
    return this.isConnected;
  }
}

export const socketService = new SocketService();
