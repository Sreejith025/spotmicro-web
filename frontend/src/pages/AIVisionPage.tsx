import React, { useEffect, useState } from 'react';
import { 
  AlertCircle, 
  Camera, 
  CameraOff, 
  CheckCircle2, 
  Cpu, 
  Eye, 
  HelpCircle, 
  Layers, 
  Maximize2, 
  ShieldAlert, 
  Zap 
} from 'lucide-react';
import {
  AutoModeStatus,
  DestinationAutoStatus,
  getVisionViewState,
  LiveVisionFrame,
  NavigationData,
  RobotStatus,
} from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { SimulatedBanner } from '../components/common/SimulatedBanner';

interface AIVisionPageProps {
  navigation: NavigationData | null;
  autoMode?: AutoModeStatus | null;
  destinationAuto?: DestinationAutoStatus | null;
  status?: RobotStatus | null;
  visionFrame?: LiveVisionFrame | null;
}

export const AIVisionPage: React.FC<AIVisionPageProps> = ({
  navigation,
  autoMode,
  destinationAuto,
  status = null,
  visionFrame = null,
}) => {
  const [streamOnline, setStreamOnline] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!visionFrame?.camera_live) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [visionFrame?.camera_live, visionFrame?.receivedAtMs]);

  const { cameraState, isLiveCamera, modeBadge, previewBadge, cameraStatusLabel } = getVisionViewState(
    visionFrame,
    status,
    nowMs
  );

  const lastFrameTimeLabel =
    isLiveCamera && visionFrame?.timestamp
      ? new Date(visionFrame.timestamp * 1000).toLocaleTimeString()
      : '—';

  const isAIDetecting =
    (isLiveCamera && Boolean(visionFrame?.model_loaded)) ||
    autoMode?.ai_detection ||
    destinationAuto?.state === 'NAVIGATING' ||
    destinationAuto?.state === 'OBSTACLE_AVOIDANCE';

  const decision =
    isLiveCamera && visionFrame?.decision
      ? visionFrame.decision.command
      : isLiveCamera
        ? 'LIVE STREAM'
        : (navigation?.decision?.command ?? 'STOP');
  const reason =
    isLiveCamera && visionFrame?.decision
      ? visionFrame.decision.reason
      : isLiveCamera
        ? visionFrame?.model_loaded
          ? 'Live Raspberry Pi camera perception active.'
          : 'Live Raspberry Pi camera stream active (YOLO inference standby).'
        : (navigation?.decision?.reason ?? 'No decision emitted');
  const detections = isLiveCamera
    ? (visionFrame?.detections ?? [])
    : (navigation?.detections ?? []);
  const fps = isLiveCamera ? (visionFrame?.fps ?? 0.0) : (navigation?.fps ?? 28.0);
  const latency = isLiveCamera
    ? (visionFrame?.inference_latency_ms ?? 0.0)
    : (navigation?.inference_latency_ms ?? 21.5);

  // Known YOLO11n class constraints
  const classNotes: Record<string, string> = {
    person: 'Critical hazard class: triggers immediate STOP in center corridor.',
    obstacle: 'General obstacle: triggers lateral avoidance (Left/Right) or Stop.',
    chair: 'Weak detection recall: lower confidence threshold applied (0.30).',
    stairs: 'Climbing disabled: stair detection triggers safety stop.',
    door: 'Caution: detected doorway is not proof that passage is traversable.',
    robot: 'Multi-robot marker: detected as non-traversable obstacle.',
  };

  return (
    <div className="space-y-6">
      <SimulatedBanner status={status} />

      {/* Perception Mode & Cloud Deployment Notice */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 font-mono text-xs shadow-2xs">
        <div className="flex items-center gap-2.5">
          <Eye className="w-4 h-4 text-fiery-teal flex-shrink-0" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-800 uppercase tracking-wide">PERCEPTION MODE:</span>
              <Badge
                variant={
                  cameraState === 'LIVE'
                    ? 'green'
                    : cameraState === 'CONNECTING'
                      ? 'amber'
                      : cameraState === 'OFFLINE'
                        ? 'red'
                        : 'teal'
                }
                className="text-[10px]"
              >
                {modeBadge}
              </Badge>
              <span className="text-slate-400">|</span>
              <span className="text-slate-600">Camera State:</span>
              <Badge
                variant={
                  cameraState === 'LIVE'
                    ? 'green'
                    : cameraState === 'CONNECTING'
                      ? 'amber'
                      : cameraState === 'OFFLINE'
                        ? 'red'
                        : 'slate'
                }
                className="text-[10px]"
              >
                {cameraState}
              </Badge>
              <span className="text-slate-400">|</span>
              <span className="text-slate-600">AI Detection:</span>
              <Badge variant={isAIDetecting ? 'green' : 'slate'} pulse={Boolean(isAIDetecting)} className="text-[10px]">
                {isAIDetecting ? 'ACTIVE' : 'STANDBY'}
              </Badge>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              {cameraState === 'LIVE'
                ? `Receiving authenticated live frames from Raspberry Pi camera (${visionFrame?.camera_backend ?? 'picamera2'}). Last frame: ${lastFrameTimeLabel}.`
                : cameraState === 'CONNECTING'
                  ? 'Raspberry Pi camera stream connecting. Displaying deterministic synthetic preview until first live frame arrives.'
                  : cameraState === 'OFFLINE'
                    ? 'Raspberry Pi camera frames unavailable or stale. Displaying deterministic synthetic preview only.'
                    : 'Live Pi camera stream is unavailable. Displaying deterministic simulated preview only.'}
            </p>
          </div>
        </div>
        <div className="text-[10px] text-slate-400 bg-white border border-slate-200 px-2.5 py-1 rounded-md uppercase self-stretch sm:self-auto text-center shrink-0 space-y-0.5">
          <div>
            Hardware Camera:{' '}
            <strong
              className={
                cameraState === 'LIVE'
                  ? 'text-emerald-700'
                  : cameraState === 'CONNECTING'
                    ? 'text-amber-600'
                    : 'text-fiery-rust'
              }
            >
              {cameraStatusLabel}
            </strong>
          </div>
          <div className="text-[9px] text-slate-500">
            Last Frame: {lastFrameTimeLabel}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Camera Stream & HUD Overlay */}
        <div className="lg:col-span-2 space-y-4">
          <Card
            title={
              isLiveCamera
                ? 'Live Raspberry Pi Camera Stream & Perception HUD'
                : 'Synthetic Camera Stream & Perception HUD'
            }
            subtitle={
              isLiveCamera
                ? `Authenticated Pi Camera Feed (${(visionFrame?.camera_backend ?? 'csi').toUpperCase()})`
                : 'YOLO11n Nano Object Detection (Simulated Preview)'
            }
            action={
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setStreamOnline(!streamOnline)}
                  className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-mono text-slate-700 border border-slate-300 transition"
                >
                  {streamOnline ? 'PAUSE VIEW' : 'RESUME VIEW'}
                </button>
                <Badge
                  variant={
                    !streamOnline || cameraState === 'OFFLINE'
                      ? 'red'
                      : cameraState === 'LIVE'
                        ? 'green'
                        : 'amber'
                  }
                >
                  {!streamOnline
                    ? 'PAUSED'
                    : cameraState === 'LIVE'
                      ? 'LIVE STREAM'
                      : cameraState === 'CONNECTING'
                        ? 'CONNECTING (SYNTHETIC)'
                        : cameraState === 'OFFLINE'
                          ? 'OFFLINE (SYNTHETIC)'
                          : 'SIMULATED STREAM'}
                </Badge>
              </div>
            }
          >
            {/* Viewport Frame */}
            <div className="relative aspect-video rounded-xl bg-slate-950 border border-slate-300 overflow-hidden flex items-center justify-center select-none shadow-xs">
              {streamOnline ? (
                <>
                  {isLiveCamera && visionFrame?.frame_b64 ? (
                    <img
                      src={`data:${visionFrame.mime_type || 'image/jpeg'};base64,${visionFrame.frame_b64}`}
                      alt="SpotMicro Live Raspberry Pi Camera Feed"
                      className="absolute inset-0 w-full h-full object-contain bg-black"
                    />
                  ) : (
                    <>
                      {/* Synthetic Hallway Background Graphic */}
                      <div className="absolute inset-0 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 opacity-90" />

                      {/* Perspective Hallway Lines in fiery teal */}
                      <svg className="absolute inset-0 w-full h-full pointer-events-none opacity-30">
                        <line x1="0" y1="100%" x2="35%" y2="45%" stroke="#0f4c5c" strokeWidth="2" />
                        <line x1="100%" y1="100%" x2="65%" y2="45%" stroke="#0f4c5c" strokeWidth="2" />
                        <line x1="35%" y1="45%" x2="65%" y2="45%" stroke="#0f4c5c" strokeWidth="2" />
                      </svg>
                    </>
                  )}

                  {/* Central Navigation Corridor Guides (corridor_x_min = 0.25, max = 0.75) */}
                  <div className="absolute top-0 bottom-0 left-[25%] w-[1px] border-l border-dashed border-fiery-amber/70" />
                  <div className="absolute top-0 bottom-0 right-[25%] w-[1px] border-r border-dashed border-fiery-amber/70" />

                  {/* Bounding Box Annotations */}
                  {detections.map((det, idx) => {
                    const [x1, y1, x2, y2] = det.bbox;
                    const leftPct = `${x1 * 100}%`;
                    const topPct = `${y1 * 100}%`;
                    const widthPct = `${(x2 - x1) * 100}%`;
                    const heightPct = `${(y2 - y1) * 100}%`;

                    const isHazard = det.class.toLowerCase() === 'person' || det.class.toLowerCase() === 'stairs';

                    return (
                      <div
                        key={idx}
                        className={`absolute border-2 rounded transition-all duration-300 ${
                          isHazard ? 'border-fiery-crimson bg-fiery-crimson/15' : 'border-fiery-amber bg-fiery-amber/15'
                        }`}
                        style={{
                          left: leftPct,
                          top: topPct,
                          width: widthPct,
                          height: heightPct,
                        }}
                      >
                        <div
                          className={`absolute -top-6 left-0 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-white uppercase whitespace-nowrap shadow-xs ${
                            isHazard ? 'bg-fiery-crimson' : 'bg-fiery-rust'
                          }`}
                        >
                          {det.class} ({(det.confidence * 100).toFixed(0)}%)
                        </div>
                      </div>
                    );
                  })}

                  {/* Top HUD Decision Banner */}
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none">
                    <div className="flex items-center gap-2">
                      <div className={`px-3 py-1 rounded-md font-mono font-bold text-xs uppercase text-white shadow-xs ${
                        decision === 'STOP' ? 'bg-fiery-crimson' : decision === 'FORWARD' ? 'bg-fiery-teal' : 'bg-fiery-amber'
                      }`}>
                        {decision}
                      </div>
                      <Badge
                        variant={
                          cameraState === 'LIVE'
                            ? 'green'
                            : cameraState === 'OFFLINE'
                              ? 'red'
                              : 'amber'
                        }
                        className="text-[9px]"
                      >
                        {previewBadge}
                      </Badge>
                    </div>

                    <div className="px-2.5 py-1 rounded bg-black/60 backdrop-blur-sm border border-white/20 text-[11px] font-mono text-fiery-amber font-semibold">
                      {fps.toFixed(1)} FPS | {latency.toFixed(1)} ms | {lastFrameTimeLabel}
                    </div>
                  </div>

                  {/* Bottom Corridor Label */}
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded bg-black/60 backdrop-blur-sm border border-white/20 text-[10px] font-mono text-white/90">
                    INTENDED NAVIGATION CORRIDOR [25% - 75%]
                  </div>
                </>
              ) : (
                <div className="text-center space-y-2 p-6">
                  <CameraOff className="w-12 h-12 text-slate-500 mx-auto" />
                  <h4 className="font-mono font-bold text-sm text-slate-300">
                    CAMERA FEED OFFLINE
                  </h4>
                  <p className="text-xs text-slate-400 font-mono max-w-sm">
                    No video input detected. In physical deployment, check Raspberry Pi Camera Module 3 or USB connection.
                  </p>
                </div>
              )}
            </div>

            {/* Decision Reason Callout */}
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs space-y-1">
              <span className="text-slate-500 text-[10px] uppercase tracking-wider block font-semibold">
                ENGINE DECISION RATIONALE:
              </span>
              <p className="text-slate-800 font-medium">
                {reason}
              </p>
            </div>
          </Card>
        </div>

        {/* Right Col: Detections List & Model Limitations */}
        <div className="space-y-6">
          {/* Active Detections */}
          <Card
            title="Detected Hazards & Objects"
            subtitle={`${detections.length} objects currently tracked`}
          >
            {detections.length === 0 ? (
              <div className="py-6 text-center text-xs font-mono text-slate-500">
                No objects detected in camera field of view.
              </div>
            ) : (
              <div className="space-y-2.5">
                {detections.map((det, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between font-mono text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-800 uppercase block">
                        {det.class}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {classNotes[det.class.toLowerCase()] ?? 'General object'}
                      </span>
                    </div>
                    <Badge variant={det.class.toLowerCase() === 'person' ? 'red' : 'amber'}>
                      {(det.confidence * 100).toFixed(1)}%
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Model Architecture & Known Limitations */}
          <Card
            title="YOLO11n Model Domain Notes"
            subtitle="Trained Weights: spotmicro_yolo11n_v1"
          >
            <div className="space-y-2 text-xs font-mono">
              <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                <span className="text-fiery-rust font-semibold block">CHAIR CLASS:</span>
                <p className="text-slate-600 leading-tight">
                  Weak chair leg recall observed during laptop training. Engine uses lowered threshold (0.30) to catch early proximity.
                </p>
              </div>

              <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                <span className="text-fiery-crimson font-semibold block">STAIRS CLASS:</span>
                <p className="text-slate-600 leading-tight">
                  Insufficient quadruped stair-climbing data. Any stair detection immediately commands emergency STOP.
                </p>
              </div>

              <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                <span className="text-fiery-amber font-semibold block">DOOR CLASS:</span>
                <p className="text-slate-600 leading-tight">
                  Door detection is not assumed traversable without forward depth confirmation from ultrasonic sensors.
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
