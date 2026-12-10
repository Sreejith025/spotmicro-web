import React, { useEffect, useState } from 'react';
import { 
  Activity, 
  AlertTriangle, 
  Battery, 
  CheckCircle, 
  Compass, 
  HelpCircle, 
  Radio, 
  Rotate3d, 
  ShieldAlert,
  ShieldCheck, 
  Wifi, 
  XCircle 
} from 'lucide-react';
import {
  getUltrasonicMonitorState,
  LiveUltrasonicTelemetry,
  RobotStatus,
  TelemetryData,
} from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { SimulatedBanner } from '../components/common/SimulatedBanner';

interface SensorsTelemetryPageProps {
  telemetry: TelemetryData | null;
  liveUltrasonic?: LiveUltrasonicTelemetry | null;
  status?: RobotStatus | null;
}

export const SensorsTelemetryPage: React.FC<SensorsTelemetryPageProps> = ({
  telemetry,
  liveUltrasonic = null,
  status = null,
}) => {
  const [obstacleThresholdCm, setObstacleThresholdCm] = useState<number>(30);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!liveUltrasonic?.connected || liveUltrasonic?.simulated) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [liveUltrasonic?.connected, liveUltrasonic?.simulated, liveUltrasonic?.receivedAtMs]);

  const { connectionState, isLive, statusLabel } = getUltrasonicMonitorState(
    liveUltrasonic,
    status,
    nowMs
  );

  const ultrasonic = telemetry?.ultrasonic;
  const imu = telemetry?.imu;
  const battery = telemetry?.battery;

  const roll = imu?.roll ?? 0;
  const pitch = imu?.pitch ?? 0;
  const heading = imu?.heading ?? 0;
  const isTiltSafe = Math.abs(roll) <= 20.0 && Math.abs(pitch) <= 20.0;

  const useLiveSensors =
    isLive ||
    connectionState === 'OFFLINE' ||
    connectionState === 'UNAVAILABLE' ||
    connectionState === 'CONNECTING';

  const directionsMeta = [
    { key: 'front' as const, label: 'Front Obstacle Sensor (J7)', pins: 'TRIG GPIO23 / ECHO GPIO24' },
    { key: 'rear' as const, label: 'Rear Proximity Sensor (J8)', pins: 'TRIG GPIO5 / ECHO GPIO6' },
    { key: 'left' as const, label: 'Left Flank Sensor (J9)', pins: 'TRIG GPIO17 / ECHO GPIO27' },
    { key: 'right' as const, label: 'Right Flank Sensor (J10)', pins: 'TRIG GPIO22 / ECHO GPIO26' },
  ];

  const sensorsList = directionsMeta.map((meta) => {
    const liveEntry = liveUltrasonic?.sensors?.[meta.key];
    const simEntry = ultrasonic?.[meta.key];
    const flatDist =
      meta.key === 'front'
        ? liveUltrasonic?.front_distance_cm
        : meta.key === 'rear'
          ? liveUltrasonic?.rear_distance_cm
          : meta.key === 'left'
            ? liveUltrasonic?.left_distance_cm
            : liveUltrasonic?.right_distance_cm;

    const distanceCm = useLiveSensors
      ? isLive
        ? (liveEntry?.distance_cm ?? flatDist ?? null)
        : null
      : (simEntry?.distance_cm ?? null);

    const valid = useLiveSensors
      ? isLive && Boolean(liveEntry?.valid ?? (distanceCm !== null && distanceCm !== undefined))
      : Boolean(simEntry?.valid ?? false);

    const rawSensorStatus = useLiveSensors
      ? (liveEntry?.status || connectionState.toLowerCase())
      : (valid ? 'simulated' : 'missing');

    return {
      ...meta,
      distanceCm,
      valid,
      rawSensorStatus,
      cautionThreshold: Math.max(obstacleThresholdCm + 20, 50),
    };
  });

  const activeObstacleAlerts = sensorsList.filter(
    (s) => s.valid && s.distanceCm !== null && s.distanceCm < obstacleThresholdCm
  );

  const lastUpdatedLabel =
    isLive && liveUltrasonic?.timestamp
      ? new Date(liveUltrasonic.timestamp * 1000).toLocaleTimeString()
      : connectionState === 'OFFLINE' && liveUltrasonic?.timestamp
        ? `${new Date(liveUltrasonic.timestamp * 1000).toLocaleTimeString()} (stale)`
        : '—';

  return (
    <div className="space-y-6">
      <SimulatedBanner status={status} />

      {/* Sensor Array Status & Rule 9 Banner */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3 shadow-2xs">
        <Radio className="w-5 h-5 text-fiery-teal flex-shrink-0 mt-0.5" />
        <div className="space-y-1 font-mono text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-800 uppercase tracking-wide">
              Rule 9 Sensor Integrity Policy:
            </span>
            <Badge variant="teal" className="text-[10px]">ENFORCED</Badge>
          </div>
          <p className="text-slate-600 text-[11px] leading-relaxed">
            Missing, stale, or out-of-range sensor readings are NEVER assumed to imply that the path is clear.
            If any critical sensor disconnects or yields invalid readings, the navigation engine enters a safe WAIT state.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Ultrasonic Transducers Array */}
        <Card
          title="HC-SR04 Four-Direction Obstacle Monitor"
          subtitle={
            isLive
              ? 'Live sequential Pi 5 HC-SR04 readings (J7–J10)'
              : connectionState === 'OFFLINE' || connectionState === 'UNAVAILABLE'
                ? 'Live Pi ultrasonic sensors currently unavailable / offline'
                : '4-Transducer Sonar Distance Tracking (Simulated)'
          }
          action={
            <Badge
              variant={
                connectionState === 'LIVE'
                  ? 'green'
                  : connectionState === 'DEGRADED' || connectionState === 'CONNECTING'
                    ? 'amber'
                    : connectionState === 'OFFLINE' || connectionState === 'UNAVAILABLE'
                      ? 'red'
                      : 'amber'
              }
              className="text-[10px]"
            >
              {statusLabel}
            </Badge>
          }
        >
          <div className="space-y-4 py-2">
            {/* Connection & Configurable Threshold Controls */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-mono text-xs">
              <div className="space-y-0.5">
                <div className="text-[10px] text-slate-500 uppercase">
                  Sensor Stream State:{' '}
                  <strong
                    className={
                      connectionState === 'LIVE'
                        ? 'text-emerald-700'
                        : connectionState === 'OFFLINE' || connectionState === 'UNAVAILABLE'
                          ? 'text-fiery-crimson'
                          : 'text-fiery-rust'
                    }
                  >
                    {connectionState}
                  </strong>
                </div>
                <div className="text-[10px] text-slate-500">
                  Last Updated: <strong className="text-slate-700">{lastUpdatedLabel}</strong>
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px] text-slate-700">
                <span className="uppercase text-[10px] text-slate-500">Obstacle Alert &lt;</span>
                <input
                  type="number"
                  min={5}
                  max={200}
                  step={5}
                  value={obstacleThresholdCm}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (Number.isFinite(parsed)) {
                      setObstacleThresholdCm(Math.max(5, Math.min(200, parsed)));
                    }
                  }}
                  className="w-16 px-2 py-1 rounded border border-slate-300 bg-white text-slate-800 font-bold text-right"
                />
                <span className="text-[10px] text-slate-500">cm</span>
              </label>
            </div>

            {activeObstacleAlerts.length > 0 && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-300 flex items-center gap-2.5 font-mono text-xs text-fiery-crimson">
                <ShieldAlert className="w-4 h-4 flex-shrink-0" />
                <span className="font-bold">
                  OBSTACLE WARNING ({'<'} {obstacleThresholdCm} cm):{' '}
                  {activeObstacleAlerts
                    .map((s) => `${s.key.toUpperCase()} (${s.distanceCm?.toFixed(1)} cm)`)
                    .join(', ')}
                </span>
              </div>
            )}

            {sensorsList.map((sensor) => {
              const d = sensor.distanceCm;
              const isValid = sensor.valid;

              let statusColor = 'text-fiery-teal';
              let barColor = 'bg-fiery-teal';
              let statusText = useLiveSensors ? 'CLEAR' : 'SIMULATED CLEAR';

              if (!isValid || d === null || d === undefined) {
                statusColor = 'text-fiery-crimson';
                barColor = 'bg-slate-300';
                statusText =
                  sensor.rawSensorStatus === 'no_echo'
                    ? 'NO ECHO / UNAVAILABLE'
                    : sensor.rawSensorStatus === 'stale'
                      ? 'STALE / OFFLINE'
                      : sensor.rawSensorStatus === 'disconnected'
                        ? 'DISCONNECTED'
                        : sensor.rawSensorStatus === 'error'
                          ? 'SENSOR ERROR'
                          : 'UNAVAILABLE';
              } else if (d < obstacleThresholdCm) {
                statusColor = 'text-fiery-crimson';
                barColor = 'bg-fiery-crimson';
                statusText = `OBSTACLE WARNING (< ${obstacleThresholdCm} cm)`;
              } else if (d < sensor.cautionThreshold) {
                statusColor = 'text-fiery-rust';
                barColor = 'bg-fiery-amber';
                statusText = 'CAUTION ZONE';
              }

              const fillPct =
                isValid && d !== null && d !== undefined ? Math.min(100, (d / 200) * 100) : 0;

              return (
                <div
                  key={sensor.key}
                  className={`p-3.5 rounded-lg border space-y-2 font-mono ${
                    isValid && d !== null && d < obstacleThresholdCm
                      ? 'bg-red-50/70 border-red-300'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-slate-800 uppercase tracking-wide block">
                        {sensor.label}
                      </span>
                      <span className="text-[10px] text-slate-400">{sensor.pins}</span>
                    </div>
                    <span className={`font-semibold text-[11px] ${statusColor}`}>
                      {statusText}
                    </span>
                  </div>

                  {/* Distance Bar */}
                  <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden border border-slate-200">
                    <div
                      className={`h-full ${barColor} transition-all duration-300`}
                      style={{ width: `${fillPct}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                    <span>
                      Reading:{' '}
                      <strong className={statusColor}>
                        {isValid && d !== null && d !== undefined
                          ? `${d.toFixed(1)} cm`
                          : 'UNAVAILABLE'}
                      </strong>
                    </span>
                    <span>Valid Range: 2 – 399 cm</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* IMU Orientation & Attitude */}
        <div className="space-y-6">
          <Card
            title="BNO055 9-DOF IMU Telemetry"
            subtitle="Euler Angles, Tilt Limit & Gyro Stability (Simulated)"
            action={
              <Badge variant="amber" className="text-[10px]">
                SIMULATED
              </Badge>
            }
          >
            <div className="space-y-4 py-2 font-mono text-xs">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 block mb-1">ROLL TILT</span>
                  <span className={`text-lg font-bold ${Math.abs(roll) > 20 ? 'text-fiery-crimson' : 'text-slate-800'}`}>
                    {roll.toFixed(1)}°
                  </span>
                  <span className="text-[9px] text-slate-400 block mt-1">Limit: ±20.0°</span>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 block mb-1">PITCH NOSE</span>
                  <span className={`text-lg font-bold ${Math.abs(pitch) > 20 ? 'text-fiery-crimson' : 'text-slate-800'}`}>
                    {pitch.toFixed(1)}°
                  </span>
                  <span className="text-[9px] text-slate-400 block mt-1">Limit: ±20.0°</span>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 block mb-1">HEADING</span>
                  <span className="text-lg font-bold text-slate-800">
                    {heading.toFixed(1)}°
                  </span>
                  <span className="text-[9px] text-slate-400 block mt-1">Yaw compass</span>
                </div>
              </div>

              {/* IMU Health Indicator */}
              <div className={`p-3 rounded-lg border flex items-center justify-between ${
                isTiltSafe
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-fiery-crimson-50 border-fiery-crimson-200 text-fiery-crimson-800 animate-pulse'
              }`}>
                <div className="flex items-center gap-2">
                  {isTiltSafe ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-fiery-crimson" />}
                  <span className="font-semibold">
                    {isTiltSafe ? 'ATTITUDE STABLE' : 'UNSAFE TILT DETECTED'}
                  </span>
                </div>
                <span className="text-[10px]">
                  {isTiltSafe ? 'Within ±20° envelope' : 'Emergency Stop Triggered'}
                </span>
              </div>
            </div>
          </Card>

          {/* Battery Status */}
          <Card
            title="Power Management (2S LiPo Battery)"
            subtitle="7.4V Nominal / 8.4V Peak Pack"
            action={
              <Badge variant="amber" className="text-[10px]">
                SIMULATED
              </Badge>
            }
          >
            <div className="space-y-4 font-mono text-xs">
              <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-3">
                  <Battery className="w-6 h-6 text-fiery-teal" />
                  <div>
                    <span className="font-bold text-slate-800 text-sm block">
                      {battery?.percentage ?? 85}% Charged
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Pack Voltage: {battery?.voltage ?? 7.84} V
                    </span>
                  </div>
                </div>
                <Badge variant={battery?.status === 'nominal' ? 'green' : 'amber'}>
                  {battery?.status ?? 'nominal'}
                </Badge>
              </div>

              <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden border border-slate-200">
                <div
                  className="h-full bg-fiery-teal rounded-full transition-all duration-300"
                  style={{ width: `${battery?.percentage ?? 85}%` }}
                />
              </div>

              <div className="text-[11px] text-slate-500 flex justify-between">
                <span>Cutoff: 6.4 V</span>
                <span>Nominal: 7.4 V</span>
                <span>Max: 8.4 V</span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
