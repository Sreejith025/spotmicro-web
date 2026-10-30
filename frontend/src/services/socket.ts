import { io, Socket } from 'socket.io-client';

class SocketService {
  private socket: Socket | null = null;
  private isConnected = false;
  private listeners: Map<string, Set<(data: any) => void>> = new Map();

  connect() {
    if (this.socket && this.socket.connected) return;

    // Use current host/port or proxy
    this.socket = io({
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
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

    this.socket.on('emergency_stop_triggered', (data) => {
      this.emitLocal('emergency_stop_triggered', data);
    });

    this.socket.on('command_executed', (data) => {
      this.emitLocal('command_executed', data);
    });
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.isConnected = false;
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
