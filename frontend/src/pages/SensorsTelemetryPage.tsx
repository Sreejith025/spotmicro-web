import React from 'react';
import { 
  Activity, 
  AlertTriangle, 
  Battery, 
  CheckCircle, 
  Compass, 
  HelpCircle, 
  Radio, 
  Rotate3d, 
  ShieldCheck, 
  Wifi, 
  XCircle 
} from 'lucide-react';
import { RobotStatus, TelemetryData } from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { SimulatedBanner } from '../components/common/SimulatedBanner';

interface SensorsTelemetryPageProps {
  telemetry: TelemetryData | null;
  status?: RobotStatus | null;
}

export const SensorsTelemetryPage: React.FC<SensorsTelemetryPageProps> = ({ telemetry, status = null }) => {
  const ultrasonic = telemetry?.ultrasonic;
  const imu = telemetry?.imu;
  const battery = telemetry?.battery;

  const roll = imu?.roll ?? 0;
  const pitch = imu?.pitch ?? 0;
  const heading = imu?.heading ?? 0;
  const isTiltSafe = Math.abs(roll) <= 20.0 && Math.abs(pitch) <= 20.0;

  const sensorsList = [
    { key: 'front', label: 'Front Obstacle Sensor', data: ultrasonic?.front, caution: 65, stop: 30 },
    { key: 'left', label: 'Left Flank Sensor', data: ultrasonic?.left, caution: 50, stop: 35 },
    { key: 'right', label: 'Right Flank Sensor', data: ultrasonic?.right, caution: 50, stop: 35 },
    { key: 'rear', label: 'Rear Proximity Sensor', data: ultrasonic?.rear, caution: 50, stop: 30 },
  ];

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
          title="HC-SR04 Ultrasonic Array"
          subtitle="4-Transducer Sonar Distance Tracking (Simulated)"
          action={
            <Badge variant="amber" className="text-[10px]">
              SIMULATED
            </Badge>
          }
        >
          <div className="space-y-4 py-2">
            {sensorsList.map((sensor) => {
              const d = sensor.data?.distance_cm;
              const isValid = sensor.data?.valid ?? false;

              let statusColor = 'text-fiery-teal';
              let barColor = 'bg-fiery-teal';
              let statusText = 'CLEAR';

              if (!isValid || d === null || d === undefined) {
                statusColor = 'text-fiery-crimson';
                barColor = 'bg-fiery-crimson';
                statusText = 'MISSING / FAULT';
              } else if (d < sensor.stop) {
                statusColor = 'text-fiery-crimson';
                barColor = 'bg-fiery-crimson';
                statusText = 'CRITICAL STOP';
              } else if (d < sensor.caution) {
                statusColor = 'text-fiery-rust';
                barColor = 'bg-fiery-amber';
                statusText = 'CAUTION ZONE';
              }

              const fillPct = d !== null && d !== undefined ? Math.min(100, (d / 200) * 100) : 0;

              return (
                <div key={sensor.key} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 font-mono">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 uppercase tracking-wide">
                      {sensor.label}
                    </span>
                    <span className={`font-semibold ${statusColor}`}>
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
                        {d !== null && d !== undefined ? `${d.toFixed(1)} cm` : 'NO DATA'}
                      </strong>
                    </span>
                    <span>Range: 2 - 400 cm</span>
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
