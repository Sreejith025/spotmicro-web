import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Maximize2,
  Minimize2,
  Radio,
  WifiOff,
  X,
} from 'lucide-react';
import {
  getVisionViewState,
  LiveVisionFrame,
  RobotStatus,
} from '../../types';
import { getOperatorToken } from '../../services/api';
import { Badge } from './Badge';

interface LiveCameraPanelProps {
  visionFrame: LiveVisionFrame | null;
  status: RobotStatus | null;
  socketConnected: boolean;
  onNavigateSettings?: () => void;
}

export const LiveCameraPanel: React.FC<LiveCameraPanelProps> = ({
  visionFrame,
  status,
  socketConnected,
  onNavigateSettings,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isModalFullscreen, setIsModalFullscreen] = useState(false);

  useEffect(() => {
    if (!visionFrame?.camera_live) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [visionFrame?.camera_live, visionFrame?.receivedAtMs]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsNativeFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  useEffect(() => {
    if (!isModalFullscreen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsModalFullscreen(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isModalFullscreen]);

  const { cameraState, isLiveCamera, cameraStatusLabel } = getVisionViewState(
    visionFrame,
    status,
    nowMs
  );

  const hasToken = Boolean(getOperatorToken());
  const fps = isLiveCamera ? (visionFrame?.fps ?? 0) : 0;
  const latencyMs = isLiveCamera ? (visionFrame?.inference_latency_ms ?? 0) : null;
  const detections = isLiveCamera ? (visionFrame?.detections ?? []) : [];
  const decision = isLiveCamera ? visionFrame?.decision : null;
  const resolutionLabel =
    isLiveCamera && visionFrame?.width && visionFrame?.height
      ? `${visionFrame.width}×${visionFrame.height}`
      : '—';
  const lastFrameTime =
    isLiveCamera && visionFrame?.timestamp
      ? new Date(visionFrame.timestamp * 1000).toLocaleTimeString()
      : '—';

  const isFullscreen = isNativeFullscreen || isModalFullscreen;

  const toggleFullscreen = async () => {
    if (isModalFullscreen) {
      setIsModalFullscreen(false);
      return;
    }
    if (document.fullscreenElement === containerRef.current) {
      try {
        await document.exitFullscreen();
      } catch {
        setIsNativeFullscreen(false);
      }
      return;
    }
    const el = containerRef.current;
    if (el && typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // Fallback to expanded modal fullscreen below
      }
    }
    setIsModalFullscreen(true);
  };

  const renderViewport = (inModal = false) => (
    <div
      ref={inModal ? undefined : containerRef}
      className={`relative bg-black border border-zinc-800 overflow-hidden flex items-center justify-center select-none ${
        inModal
          ? 'w-full h-full rounded-none'
          : isNativeFullscreen
            ? 'w-screen h-screen rounded-none'
            : 'aspect-video rounded-xl'
      }`}
    >
      {isLiveCamera && visionFrame?.frame_b64 ? (
        <>
          <img
            src={`data:${visionFrame.mime_type || 'image/jpeg'};base64,${visionFrame.frame_b64}`}
            alt="SpotMicro Live Raspberry Pi CSI Camera Stream"
            className="absolute inset-0 w-full h-full object-contain bg-black"
          />

          {/* Live AI Detection Bounding Boxes */}
          {detections.map((det, idx) => {
            const [x1, y1, x2, y2] = det.bbox;
            const isHazard =
              det.class.toLowerCase() === 'person' ||
              det.class.toLowerCase() === 'stairs';

            return (
              <div
                key={`${det.class}-${idx}`}
                className={`absolute border-2 rounded transition-all duration-150 pointer-events-none ${
                  isHazard
                    ? 'border-fiery-crimson bg-fiery-crimson/15'
                    : 'border-fiery-amber bg-fiery-amber/15'
                }`}
                style={{
                  left: `${x1 * 100}%`,
                  top: `${y1 * 100}%`,
                  width: `${(x2 - x1) * 100}%`,
                  height: `${(y2 - y1) * 100}%`,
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
        </>
      ) : (
        /* Clear Offline / Disconnected Camera State */
        <div className="relative z-10 text-center px-6 py-8 max-w-md space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">
            {cameraState === 'CONNECTING' ? (
              <Radio className="w-7 h-7 text-fiery-amber animate-pulse" />
            ) : !socketConnected ? (
              <WifiOff className="w-7 h-7 text-red-400" />
            ) : (
              <CameraOff className="w-7 h-7 text-slate-400" />
            )}
          </div>

          <div className="space-y-1">
            <h4 className="font-mono font-bold text-sm text-slate-100 uppercase tracking-wider">
              {cameraState === 'CONNECTING'
                ? 'CONNECTING TO PI CSI CAMERA...'
                : !socketConnected
                  ? 'CAMERA STREAM DISCONNECTED'
                  : 'CAMERA OFFLINE'}
            </h4>
            <p className="text-xs font-mono text-slate-400 leading-relaxed">
              {visionFrame?.reason
                ? visionFrame.reason
                : !socketConnected
                  ? 'WebSocket link to the dashboard backend is offline. Live camera frames cannot be received.'
                  : cameraState === 'CONNECTING'
                    ? 'Raspberry Pi Robot Agent is connected. Waiting for authenticated CSI camera frames over Socket.IO.'
                    : 'No live Raspberry Pi CSI camera stream is active. Connect the Pi Robot Agent with camera enabled to view real-time video.'}
            </p>
          </div>

          {!hasToken && (
            <div className="pt-1">
              <button
                type="button"
                onClick={onNavigateSettings}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-mono text-fiery-teal-300 transition"
              >
                Configure Operator Token in Settings →
              </button>
            </div>
          )}
        </div>
      )}

      {/* Top Overlay HUD: Status, FPS & Fullscreen Toggle */}
      <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2 pointer-events-none">
          <Badge
            variant={
              isLiveCamera
                ? 'green'
                : cameraState === 'CONNECTING'
                  ? 'amber'
                  : 'red'
            }
            pulse={isLiveCamera || cameraState === 'CONNECTING'}
            className="text-[10px]"
          >
            {isLiveCamera ? 'LIVE CSI' : cameraState === 'CONNECTING' ? 'CONNECTING' : 'OFFLINE'}
          </Badge>

          {decision?.command && (
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase text-white ${
                decision.command === 'STOP'
                  ? 'bg-fiery-crimson'
                  : decision.command === 'FORWARD'
                    ? 'bg-fiery-teal'
                    : 'bg-fiery-amber text-black'
              }`}
            >
              AI: {decision.command}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-sm border border-white/15 text-[11px] font-mono text-slate-200 flex items-center gap-2 pointer-events-none">
            <span className={isLiveCamera ? 'text-emerald-300 font-bold' : 'text-slate-400'}>
              {fps.toFixed(1)} FPS
            </span>
            {latencyMs !== null && (
              <>
                <span className="text-zinc-600">|</span>
                <span className="text-fiery-amber">{latencyMs.toFixed(0)} ms</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-1.5 rounded-full bg-black/75 hover:bg-zinc-800 backdrop-blur-sm border border-white/15 text-slate-200 hover:text-white transition"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Camera View'}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Camera View'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Bottom Metadata Bar */}
      <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-2 pointer-events-none z-20">
        <div className="px-2.5 py-1 rounded-md bg-black/70 backdrop-blur-sm border border-white/10 text-[10px] font-mono text-slate-300">
          SOURCE: {cameraStatusLabel} • {resolutionLabel}
        </div>
        <div className="px-2.5 py-1 rounded-md bg-black/70 backdrop-blur-sm border border-white/10 text-[10px] font-mono text-slate-400">
          FRAME: {lastFrameTime}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {renderViewport(false)}

      {/* Camera & AI Detection Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs">
        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
          <span className="text-[10px] text-slate-500 uppercase block">STREAM STATUS</span>
          <span
            className={`font-bold ${
              isLiveCamera
                ? 'text-emerald-700'
                : cameraState === 'CONNECTING'
                  ? 'text-fiery-rust'
                  : 'text-fiery-crimson'
            }`}
          >
            {isLiveCamera ? 'CONNECTED' : cameraState === 'CONNECTING' ? 'CONNECTING' : 'OFFLINE'}
          </span>
        </div>

        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
          <span className="text-[10px] text-slate-500 uppercase block">CAMERA FPS</span>
          <span className="font-bold text-slate-800">
            {isLiveCamera ? `${fps.toFixed(1)} fps` : '0.0 fps'}
          </span>
        </div>

        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
          <span className="text-[10px] text-slate-500 uppercase block">AI DETECTIONS</span>
          <span className="font-bold text-fiery-teal">
            {isLiveCamera ? `${detections.length} active` : 'UNAVAILABLE'}
          </span>
        </div>

        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
          <span className="text-[10px] text-slate-500 uppercase block">BACKEND</span>
          <span className="font-bold text-slate-700 truncate block">
            {isLiveCamera ? (visionFrame?.camera_backend || 'CSI').toUpperCase() : 'DISCONNECTED'}
          </span>
        </div>
      </div>

      {/* Live Detections List (only when live) */}
      {isLiveCamera && detections.length > 0 && (
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 font-mono text-xs">
          <div className="flex items-center justify-between text-[10px] text-slate-500 uppercase">
            <span>LIVE BOUNDING BOX DETECTIONS</span>
            <span className="text-emerald-700 font-semibold">{detections.length} OBJECT(S)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {detections.map((det, idx) => (
              <Badge
                key={`${det.class}-pill-${idx}`}
                variant={
                  det.class.toLowerCase() === 'person' || det.class.toLowerCase() === 'stairs'
                    ? 'red'
                    : 'amber'
                }
                className="text-[10px]"
              >
                {det.class} {(det.confidence * 100).toFixed(0)}%
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* Fallback Fullscreen Modal */}
      {isModalFullscreen && (
        <div
          className="fixed inset-0 z-50 bg-black flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen Live Camera View"
        >
          <div className="flex items-center justify-between px-4 py-2.5 bg-zinc-950 border-b border-zinc-800 font-mono text-xs">
            <div className="flex items-center gap-2 text-slate-100 font-bold">
              <Camera className="w-4 h-4 text-fiery-teal-300" />
              <span>SPOTMICRO LIVE CSI CAMERA</span>
            </div>
            <button
              type="button"
              onClick={() => setIsModalFullscreen(false)}
              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-slate-300 hover:text-white flex items-center gap-1"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
          <div className="flex-1 relative">{renderViewport(true)}</div>
        </div>
      )}
    </div>
  );
};

