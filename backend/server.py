"""
SpotMicro Web Dashboard Flask Backend Server (Stage 3)
======================================================
REST API and WebSocket server providing real-time telemetry, manual control,
and AI perception updates for the SpotMicro quadruped web dashboard.

SAFETY CONSTRAINTS:
- Simulation mode is ENABLED by default.
- Strictly NO physical servo, GPIO, I2C, PCA9685, or motor activation.
- Does NOT dispatch physical commands to GaitController or PCA9685 in this stage.
- Emergency Stop immediately overrides all movement.
- CORS is restricted to local development origins.
- Server binds to 127.0.0.1 by default (never exposed to public internet).
"""

from __future__ import annotations

import base64
import binascii
import logging
import math
import os
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict

# Ensure relevant directories are in sys.path for both monorepo and standalone repo contexts
BACKEND_DIR = Path(__file__).resolve().parent
REPO_ROOT = BACKEND_DIR.parent
MONOREPO_ROOT = REPO_ROOT.parent

for p in (str(MONOREPO_ROOT), str(REPO_ROOT), str(BACKEND_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_socketio import SocketIO, emit
from werkzeug.middleware.proxy_fix import ProxyFix

try:
    from web.backend.simulation import SpotMicroSimulator
except ImportError:
    try:
        from backend.simulation import SpotMicroSimulator
    except ImportError:
        from simulation import SpotMicroSimulator

try:
    from web.backend.security import (
        apply_security_headers,
        authenticate_socket_connection,
        get_secret_key,
        rate_limit,
        rate_limiter,
        register_security_error_handlers,
        require_operator_token,
        resolve_cors_origins,
        validate_command_parameters,
        validate_logs_limit,
        verify_operator_token,
    )
except ImportError:
    try:
        from backend.security import (
            apply_security_headers,
            authenticate_socket_connection,
            get_secret_key,
            rate_limit,
            rate_limiter,
            register_security_error_handlers,
            require_operator_token,
            resolve_cors_origins,
            validate_command_parameters,
            validate_logs_limit,
            verify_operator_token,
        )
    except ImportError:
        from security import (
            apply_security_headers,
            authenticate_socket_connection,
            get_secret_key,
            rate_limit,
            rate_limiter,
            register_security_error_handlers,
            require_operator_token,
            resolve_cors_origins,
            validate_command_parameters,
            validate_logs_limit,
            verify_operator_token,
        )

# Configure structured logging
logging.basicConfig(
    level=logging.INFO,
    format="[%(asctime)s] [%(levelname)s] [SpotMicroBackend] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("SpotMicroBackend")

# Initialize Flask app
app = Flask(__name__)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1)
app.config["SECRET_KEY"] = get_secret_key()

cors_origins = resolve_cors_origins()

# Configure CORS
CORS(
    app,
    resources={r"/api/*": {"origins": cors_origins}},
    supports_credentials=True,
)

# Apply standard security headers to all responses
app.after_request(apply_security_headers)

# Register standard JSON security error handlers (no stack traces)
register_security_error_handlers(app)

# Initialize Flask-SocketIO with threading mode
socketio = SocketIO(
    app,
    cors_allowed_origins=cors_origins,
    async_mode="threading",
)

# Global simulation service
simulator = SpotMicroSimulator()
simulator.start()

# ---------------------------------------------------------------------------
# Robot Agent Connection & Hardware Status Registry
# ---------------------------------------------------------------------------
_connected_robot_agents: dict[str, Dict[str, Any]] = {}
_authenticated_sessions: set[str] = set()
_robot_agents_lock = threading.Lock()

_HARDWARE_STATUS_KEYS = frozenset({
    "robot_id",
    "connected",
    "robot_connected",
    "hardware_enabled",
    "hardware_ready",
    "hardware_active",
    "safety_state",
    "emergency_stop",
    "watchdog_stale",
    "camera_enabled",
    "camera_online",
    "camera_status",
    "ultrasonic_enabled",
    "ultrasonic_online",
})


def _sanitize_robot_status(data: Any, existing: Dict[str, Any] | None = None) -> Dict[str, Any]:
    """Extracts sanitized non-secret hardware/safety/camera state from a robot agent payload."""
    base: Dict[str, Any] = dict(existing) if existing else {
        "robot_id": "pi5",
        "connected": True,
        "hardware_enabled": False,
        "hardware_ready": False,
        "hardware_active": False,
        "safety_state": "SAFE",
        "emergency_stop": False,
        "watchdog_stale": False,
        "camera_enabled": False,
        "camera_online": False,
        "camera_status": "SIMULATED",
        "ultrasonic_enabled": False,
        "ultrasonic_online": False,
    }
    if isinstance(data, dict):
        if isinstance(data.get("robot_id"), str) and data["robot_id"].strip():
            base["robot_id"] = data["robot_id"].strip()[:32]
        elif isinstance(data.get("agent"), str) and data["agent"].strip():
            base["robot_id"] = data["agent"].strip()[:32]

        for flag in (
            "hardware_enabled",
            "hardware_ready",
            "hardware_active",
            "emergency_stop",
            "watchdog_stale",
            "camera_enabled",
            "camera_online",
            "ultrasonic_enabled",
            "ultrasonic_online",
        ):
            if flag in data:
                base[flag] = data.get(flag) is True

        if "safety_state" in data and isinstance(data.get("safety_state"), str):
            raw_state = data["safety_state"].strip().upper()
            if raw_state in ("SAFE", "ESTOP", "STALE", "DISCONNECTED", "UNSAFE", "SAFE_IDLE"):
                base["safety_state"] = raw_state

        if "camera_status" in data and isinstance(data.get("camera_status"), str):
            raw_cam = data["camera_status"].strip().upper()
            if raw_cam in ("LIVE", "CONNECTING", "OFFLINE", "SIMULATED"):
                base["camera_status"] = raw_cam

    # Fail-closed runtime recomputation
    if base["emergency_stop"]:
        base["safety_state"] = "ESTOP"
    elif base["watchdog_stale"]:
        base["safety_state"] = "STALE"

    base["hardware_active"] = bool(
        base["connected"]
        and base["hardware_enabled"]
        and base["hardware_ready"]
        and base["hardware_active"]
        and not base["emergency_stop"]
        and not base["watchdog_stale"]
        and base["safety_state"] == "SAFE"
    )
    base["last_seen"] = time.time()
    return base


def is_robot_agent_connected() -> bool:
    """Returns True if at least one authenticated Robot Agent is currently connected."""
    with _robot_agents_lock:
        return len(_connected_robot_agents) > 0


def get_connected_robot_agent_count() -> int:
    """Returns count of active authenticated Robot Agent clients."""
    with _robot_agents_lock:
        return len(_connected_robot_agents)


def is_session_authenticated(sid: str) -> bool:
    """Returns True if the given Socket.IO session ID has authenticated."""
    with _robot_agents_lock:
        return sid in _authenticated_sessions


def register_robot_agent_session(sid: str, status_data: Any = None):
    """Registers a Socket.IO session ID as an active Robot Agent with safe status defaults."""
    with _robot_agents_lock:
        existing = _connected_robot_agents.get(sid)
        entry = _sanitize_robot_status(status_data, existing=existing)
        entry["sid"] = sid
        entry["connected"] = True
        _connected_robot_agents[sid] = entry
        logger.info(
            f"Robot Agent registered (sid: {sid}, hardware_enabled={entry['hardware_enabled']}, "
            f"hardware_ready={entry['hardware_ready']}, hardware_active={entry['hardware_active']}). "
            f"Active agents: {len(_connected_robot_agents)}"
        )


def update_robot_agent_status(sid: str, status_data: Any) -> bool:
    """Updates hardware/safety telemetry for a registered Robot Agent session."""
    with _robot_agents_lock:
        if sid not in _connected_robot_agents:
            return False
        entry = _sanitize_robot_status(status_data, existing=_connected_robot_agents[sid])
        entry["sid"] = sid
        entry["connected"] = True
        _connected_robot_agents[sid] = entry
        return True


def unregister_robot_agent_session(sid: str) -> bool:
    """Unregisters a Socket.IO session ID from active Robot Agents. Returns True if removed."""
    with _robot_agents_lock:
        if sid in _connected_robot_agents:
            _connected_robot_agents.pop(sid, None)
            logger.info(f"Robot Agent unregistered (sid: {sid}). Remaining: {len(_connected_robot_agents)}")
            return True
        return False


def clear_connected_robot_agents():
    """Clears all registered robot agent, auth, and live vision sessions (for test isolation and teardown)."""
    with _robot_agents_lock:
        _connected_robot_agents.clear()
        _authenticated_sessions.clear()
    clear_live_vision_frame()
    clear_live_ultrasonic_telemetry()


# ---------------------------------------------------------------------------
# Live Camera Vision Frame Registry
# ---------------------------------------------------------------------------
CAMERA_FRAME_TTL_S = 5.0
MAX_CAMERA_FRAME_BYTES = 500_000
MAX_CAMERA_FRAME_B64_CHARS = 700_000
_live_vision_lock = threading.Lock()
_live_vision_frame: Dict[str, Any] | None = None
_last_vision_broadcast_live: bool = False


def clear_live_vision_frame():
    """Clears stored live camera frame (on agent disconnect or test teardown)."""
    global _live_vision_frame, _last_vision_broadcast_live
    with _live_vision_lock:
        _live_vision_frame = None
        _last_vision_broadcast_live = False


def update_live_vision_frame(sid: str, data: Any) -> tuple[bool, str]:
    """
    Validates and stores a live camera frame (binary JPEG bytes preferred, or base64 JPEG)
    from an authenticated Robot Agent. Synthetic frames (simulated=True) are stored
    transparently as simulated=True and are NEVER marked camera_live=True or simulated=False.
    """
    global _live_vision_frame, _last_vision_broadcast_live

    if not isinstance(data, dict):
        return False, "Invalid camera frame payload"

    mime_type = str(data.get("mime_type") or "image/jpeg").strip().lower()
    if mime_type != "image/jpeg":
        return False, f"Unsupported mime_type: {mime_type}"

    raw_binary = data.get("frame_jpeg")
    frame_b64: str | None = None
    if isinstance(raw_binary, (bytes, bytearray, memoryview)):
        raw_bytes = bytes(raw_binary)
        if not raw_bytes:
            return False, "Empty frame_jpeg payload"
        if len(raw_bytes) > MAX_CAMERA_FRAME_BYTES:
            return False, "Binary frame payload exceeds max allowed size"
        if not raw_bytes.startswith(b"\xff\xd8"):
            return False, "Invalid JPEG header in frame_jpeg"
        frame_b64 = base64.b64encode(raw_bytes).decode("ascii")
    else:
        raw_b64 = data.get("frame_b64")
        if not isinstance(raw_b64, str) or not raw_b64.strip():
            return False, "Missing frame_jpeg or frame_b64"
        candidate_b64 = raw_b64.strip()
        if len(candidate_b64) > MAX_CAMERA_FRAME_B64_CHARS:
            return False, "Frame payload exceeds max allowed size"
        try:
            decoded = base64.b64decode(candidate_b64, validate=True)
        except (binascii.Error, ValueError):
            return False, "Malformed base64 in frame_b64"
        if not decoded.startswith(b"\xff\xd8"):
            return False, "Invalid JPEG header in frame_b64"
        frame_b64 = candidate_b64

    # Fail closed: treat missing/non-False simulated flag as simulated=True
    is_simulated = data.get("simulated") is not False

    raw_dets = data.get("detections")
    sanitized_dets: list[Dict[str, Any]] = []
    if isinstance(raw_dets, list):
        for item in raw_dets[:20]:
            if not isinstance(item, dict):
                continue
            bbox = item.get("bbox")
            if isinstance(bbox, (list, tuple)) and len(bbox) == 4:
                try:
                    sanitized_dets.append({
                        "class": str(item.get("class", "object"))[:32],
                        "confidence": float(item.get("confidence", 0.0)),
                        "bbox": [float(bbox[0]), float(bbox[1]), float(bbox[2]), float(bbox[3])],
                    })
                except (TypeError, ValueError):
                    continue

    raw_decision = data.get("decision")
    sanitized_decision: Dict[str, Any] | None = None
    if isinstance(raw_decision, dict) and isinstance(raw_decision.get("command"), str):
        sanitized_decision = {
            "command": raw_decision["command"].strip()[:32],
            "reason": str(raw_decision.get("reason", ""))[:200],
            "sub_action": raw_decision.get("sub_action"),
            "timestamp": float(raw_decision.get("timestamp", time.time())),
        }

    now = time.time()
    entry: Dict[str, Any] = {
        "sid": sid,
        "robot_id": str(data.get("robot_id") or "pi5")[:32],
        "frame_b64": frame_b64,
        "mime_type": "image/jpeg",
        "width": int(data.get("width") or 640),
        "height": int(data.get("height") or 480),
        "simulated": is_simulated,
        "camera_backend": str(data.get("camera_backend") or ("synthetic" if is_simulated else "camera"))[:32],
        "fps": float(data.get("fps") or 0.0),
        "inference_latency_ms": float(data.get("inference_latency_ms") or 0.0),
        "model_loaded": data.get("model_loaded") is True,
        "detections": sanitized_dets,
        "decision": sanitized_decision,
        "timestamp": float(data.get("timestamp") or now),
        "received_at": now,
    }

    with _live_vision_lock:
        _live_vision_frame = entry
        _last_vision_broadcast_live = not is_simulated
    return True, "ok"


def get_live_vision_state(frame_ttl_s: float = CAMERA_FRAME_TTL_S) -> Dict[str, Any]:
    """
    Returns live camera frame snapshot if a Robot Agent is connected and a fresh
    frame arrived within `frame_ttl_s`. Never marks synthetic or stale frames as live.
    """
    robot_online = is_robot_agent_connected()
    with _live_vision_lock:
        entry = dict(_live_vision_frame) if _live_vision_frame is not None else None

    if not robot_online or entry is None:
        return {
            "camera_live": False,
            "camera_online": False,
            "simulated": True,
            "stale": False,
            "frame_b64": None,
            "mime_type": None,
            "camera_backend": None,
            "reason": "Robot agent disconnected" if not robot_online else "No live camera stream active",
            "timestamp": time.time(),
        }

    age_s = time.time() - float(entry.get("received_at", 0.0))
    if age_s > float(frame_ttl_s):
        return {
            "camera_live": False,
            "camera_online": False,
            "simulated": True,
            "stale": True,
            "frame_b64": None,
            "mime_type": None,
            "camera_backend": entry.get("camera_backend"),
            "reason": f"Live camera frame timed out ({age_s:.1f}s > {frame_ttl_s:.1f}s)",
            "timestamp": time.time(),
        }

    is_simulated = bool(entry.get("simulated", True))
    return {
        "camera_live": not is_simulated,
        "camera_online": True,
        "simulated": is_simulated,
        "stale": False,
        "robot_id": entry.get("robot_id", "pi5"),
        "frame_b64": entry.get("frame_b64"),
        "mime_type": entry.get("mime_type", "image/jpeg"),
        "width": entry.get("width", 640),
        "height": entry.get("height", 480),
        "camera_backend": entry.get("camera_backend"),
        "fps": entry.get("fps", 0.0),
        "inference_latency_ms": entry.get("inference_latency_ms", 0.0),
        "model_loaded": entry.get("model_loaded", False),
        "detections": entry.get("detections", []),
        "decision": entry.get("decision"),
        "timestamp": entry.get("timestamp", time.time()),
    }


# ---------------------------------------------------------------------------
# Live Four-Direction Ultrasonic Telemetry Registry
# ---------------------------------------------------------------------------
ULTRASONIC_TTL_S = 5.0
ULTRASONIC_MIN_DISTANCE_CM = 2.0
ULTRASONIC_MAX_DISTANCE_CM = 400.0
DEFAULT_ULTRASONIC_THRESHOLD_CM = 30.0
_ULTRASONIC_PIN_META: Dict[str, Dict[str, Any]] = {
    "front": {"connector": "J7", "trig_pin": 23, "echo_pin": 24},
    "rear": {"connector": "J8", "trig_pin": 5, "echo_pin": 6},
    "left": {"connector": "J9", "trig_pin": 17, "echo_pin": 27},
    "right": {"connector": "J10", "trig_pin": 22, "echo_pin": 26},
}
_live_ultrasonic_lock = threading.Lock()
_live_ultrasonic_telemetry: Dict[str, Any] | None = None
_last_ultrasonic_broadcast_online: bool = False


def clear_live_ultrasonic_telemetry():
    """Clears stored live Pi ultrasonic sensor telemetry."""
    global _live_ultrasonic_telemetry, _last_ultrasonic_broadcast_online
    with _live_ultrasonic_lock:
        _live_ultrasonic_telemetry = None
        _last_ultrasonic_broadcast_online = False


def _empty_ultrasonic_sensors(status_label: str) -> Dict[str, Dict[str, Any]]:
    return {
        direction: {
            "distance_cm": None,
            "valid": False,
            "status": status_label,
            "obstacle_warning": False,
            "unit": "cm",
            "simulated": True,
            **meta,
        }
        for direction, meta in _ULTRASONIC_PIN_META.items()
    }


def _sanitize_ultrasonic_value(raw_val: Any) -> float | None:
    """Returns distance in cm within [2.0, 400.0), or None if unavailable/invalid."""
    if raw_val is None or isinstance(raw_val, bool):
        return None
    try:
        num = float(raw_val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    if num < ULTRASONIC_MIN_DISTANCE_CM or num >= ULTRASONIC_MAX_DISTANCE_CM:
        return None
    return round(num, 1)


def update_live_ultrasonic_telemetry(sid: str, data: Any) -> tuple[bool, str]:
    """
    Validates and stores four-direction ultrasonic sensor telemetry from an
    authenticated Robot Agent. Missing echoes or invalid readings are stored
    as None (null) with valid=False — never as a fake 400 cm reading.
    """
    global _live_ultrasonic_telemetry, _last_ultrasonic_broadcast_online

    if not isinstance(data, dict):
        return False, "Invalid ultrasonic telemetry payload"

    raw_thresh = data.get("obstacle_threshold_cm", DEFAULT_ULTRASONIC_THRESHOLD_CM)
    try:
        threshold_cm = float(raw_thresh)
        if not math.isfinite(threshold_cm) or threshold_cm <= 0 or threshold_cm > 400.0:
            threshold_cm = DEFAULT_ULTRASONIC_THRESHOLD_CM
    except (TypeError, ValueError):
        threshold_cm = DEFAULT_ULTRASONIC_THRESHOLD_CM

    is_simulated = data.get("simulated") is True
    raw_sensors = data.get("sensors") if isinstance(data.get("sensors"), dict) else {}

    sensors_out: Dict[str, Dict[str, Any]] = {}
    for direction, pin_meta in _ULTRASONIC_PIN_META.items():
        flat_key = f"{direction}_distance_cm"
        raw_entry = raw_sensors.get(direction) if isinstance(raw_sensors.get(direction), dict) else {}

        raw_dist = raw_entry.get("distance_cm") if "distance_cm" in raw_entry else data.get(flat_key)
        raw_status = str(raw_entry.get("status") or "").strip().lower()
        clean_dist = _sanitize_ultrasonic_value(raw_dist)

        if raw_status in ("no_echo", "error", "unavailable", "out_of_range", "disconnected"):
            clean_dist = None

        if clean_dist is None:
            status_label = (
                raw_status
                if raw_status in ("no_echo", "error", "unavailable", "out_of_range", "disconnected")
                else "unavailable"
            )
            valid = False
            obstacle_warning = False
        else:
            valid = True
            obstacle_warning = clean_dist < threshold_cm
            status_label = "obstacle" if obstacle_warning else "ok"

        sensors_out[direction] = {
            "distance_cm": clean_dist,
            "valid": valid,
            "status": status_label,
            "obstacle_warning": obstacle_warning,
            "unit": "cm",
            "simulated": is_simulated,
            **pin_meta,
        }

    online_count = sum(1 for item in sensors_out.values() if item["valid"])
    if is_simulated:
        state_str = "SIMULATED"
    elif online_count == 4:
        state_str = "LIVE"
    elif online_count > 0:
        state_str = "DEGRADED"
    else:
        state_str = "UNAVAILABLE"

    now = time.time()
    try:
        payload_ts = float(data.get("timestamp", now))
        if not math.isfinite(payload_ts) or payload_ts <= 0:
            payload_ts = now
    except (TypeError, ValueError):
        payload_ts = now

    entry: Dict[str, Any] = {
        "sid": sid,
        "robot_id": str(data.get("robot_id") or "pi5")[:32],
        "connected": True,
        "online": online_count > 0,
        "stale": False,
        "simulated": is_simulated,
        "status": state_str,
        "front_distance_cm": sensors_out["front"]["distance_cm"],
        "rear_distance_cm": sensors_out["rear"]["distance_cm"],
        "left_distance_cm": sensors_out["left"]["distance_cm"],
        "right_distance_cm": sensors_out["right"]["distance_cm"],
        "sensors": sensors_out,
        "sensor_status": {
            "enabled": True,
            "connected": online_count > 0,
            "state": state_str,
            "online_count": online_count,
            "total_sensors": 4,
        },
        "obstacle_threshold_cm": round(threshold_cm, 1),
        "obstacle_detected": any(item["obstacle_warning"] for item in sensors_out.values()),
        "timestamp": payload_ts,
        "received_at": now,
    }

    with _live_ultrasonic_lock:
        _live_ultrasonic_telemetry = entry
        _last_ultrasonic_broadcast_online = not is_simulated

    return True, "ok"


def get_live_ultrasonic_state(ttl_s: float = ULTRASONIC_TTL_S) -> Dict[str, Any]:
    """
    Returns live ultrasonic telemetry snapshot if a Robot Agent is connected and a
    fresh reading arrived within `ttl_s`. Missing/stale readings always report None.
    """
    robot_online = is_robot_agent_connected()
    with _live_ultrasonic_lock:
        entry = dict(_live_ultrasonic_telemetry) if _live_ultrasonic_telemetry is not None else None

    if not robot_online or entry is None:
        status_label = "disconnected" if not robot_online else "unavailable"
        return {
            "connected": robot_online,
            "online": False,
            "stale": False,
            "simulated": True,
            "status": "DISCONNECTED" if not robot_online else "UNAVAILABLE",
            "front_distance_cm": None,
            "rear_distance_cm": None,
            "left_distance_cm": None,
            "right_distance_cm": None,
            "sensors": _empty_ultrasonic_sensors(status_label),
            "sensor_status": {
                "enabled": False,
                "connected": False,
                "state": "DISCONNECTED" if not robot_online else "UNAVAILABLE",
                "online_count": 0,
                "total_sensors": 4,
            },
            "obstacle_threshold_cm": DEFAULT_ULTRASONIC_THRESHOLD_CM,
            "obstacle_detected": False,
            "reason": "Robot agent disconnected" if not robot_online else "No ultrasonic telemetry received",
            "timestamp": time.time(),
        }

    age_s = time.time() - float(entry.get("received_at", 0.0))
    if age_s > float(ttl_s):
        return {
            "connected": True,
            "online": False,
            "stale": True,
            "simulated": True,
            "status": "STALE",
            "front_distance_cm": None,
            "rear_distance_cm": None,
            "left_distance_cm": None,
            "right_distance_cm": None,
            "sensors": _empty_ultrasonic_sensors("stale"),
            "sensor_status": {
                "enabled": True,
                "connected": False,
                "state": "STALE",
                "online_count": 0,
                "total_sensors": 4,
            },
            "obstacle_threshold_cm": entry.get("obstacle_threshold_cm", DEFAULT_ULTRASONIC_THRESHOLD_CM),
            "obstacle_detected": False,
            "reason": f"Ultrasonic telemetry timed out ({age_s:.1f}s > {ttl_s:.1f}s)",
            "timestamp": entry.get("timestamp", time.time()),
        }

    return {
        "connected": True,
        "online": bool(entry.get("online")),
        "stale": False,
        "simulated": bool(entry.get("simulated", False)),
        "status": entry.get("status", "UNAVAILABLE"),
        "robot_id": entry.get("robot_id", "pi5"),
        "front_distance_cm": entry.get("front_distance_cm"),
        "rear_distance_cm": entry.get("rear_distance_cm"),
        "left_distance_cm": entry.get("left_distance_cm"),
        "right_distance_cm": entry.get("right_distance_cm"),
        "sensors": entry.get("sensors", _empty_ultrasonic_sensors("unavailable")),
        "sensor_status": entry.get("sensor_status", {}),
        "obstacle_threshold_cm": entry.get("obstacle_threshold_cm", DEFAULT_ULTRASONIC_THRESHOLD_CM),
        "obstacle_detected": bool(entry.get("obstacle_detected", False)),
        "timestamp": entry.get("timestamp", time.time()),
    }


def get_robot_hardware_summary() -> Dict[str, Any]:
    """
    Computes the authoritative dynamic simulation/hardware state from
    connected Robot Agent telemetry and backend Emergency Stop state.
    """
    backend_estop = bool(simulator.state.emergency_stop)
    with _robot_agents_lock:
        if not _connected_robot_agents:
            return {
                "robot_connected": False,
                "robot_count": 0,
                "robot_id": None,
                "hardware_enabled": False,
                "hardware_ready": False,
                "hardware_active": False,
                "safety_state": "ESTOP" if backend_estop else "DISCONNECTED",
                "emergency_stop": backend_estop,
                "camera_enabled": False,
                "camera_online": False,
                "camera_status": "OFFLINE",
                "ultrasonic_enabled": False,
                "ultrasonic_online": False,
                "mode": "simulation",
                "simulated": True,
                "label": "SIMULATED / DEMO",
            }

        # Pick most recently seen agent (preferring hardware_active if multiple)
        agents = list(_connected_robot_agents.values())
        agents.sort(
            key=lambda e: (bool(e.get("hardware_active")), float(e.get("last_seen", 0.0))),
            reverse=True,
        )
        primary = agents[0]
        agent_estop = bool(primary.get("emergency_stop")) or backend_estop
        hw_enabled = bool(primary.get("hardware_enabled"))
        hw_ready = bool(primary.get("hardware_ready"))
        safety_state = "ESTOP" if agent_estop else str(primary.get("safety_state", "SAFE")).upper()

        hw_active = bool(
            hw_enabled
            and hw_ready
            and primary.get("hardware_active") is True
            and not agent_estop
            and not primary.get("watchdog_stale")
            and safety_state == "SAFE"
        )
        mode = "hardware" if hw_active else "simulation"
        return {
            "robot_connected": True,
            "robot_count": len(agents),
            "robot_id": primary.get("robot_id", "pi5"),
            "hardware_enabled": hw_enabled,
            "hardware_ready": hw_ready,
            "hardware_active": hw_active,
            "safety_state": safety_state,
            "emergency_stop": agent_estop,
            "camera_enabled": bool(primary.get("camera_enabled", False)),
            "camera_online": bool(primary.get("camera_online", False)),
            "camera_status": str(primary.get("camera_status", "SIMULATED")),
            "ultrasonic_enabled": bool(primary.get("ultrasonic_enabled", False)),
            "ultrasonic_online": bool(primary.get("ultrasonic_online", False)),
            "mode": mode,
            "simulated": not hw_active,
            "label": "HARDWARE CONNECTED" if hw_active else "SIMULATED / DEMO",
        }


def _build_enriched_status() -> Dict[str, Any]:
    """Combines simulator telemetry status with authoritative Pi Robot Agent state."""
    st = simulator.get_status()
    summary = get_robot_hardware_summary()
    st["robot_connected"] = summary["robot_connected"]
    st["robot_id"] = summary["robot_id"]
    st["hardware_enabled"] = summary["hardware_enabled"]
    st["hardware_ready"] = summary["hardware_ready"]
    st["hardware_active"] = summary["hardware_active"]
    st["safety_state"] = summary["safety_state"]
    st["emergency_stop"] = bool(st.get("emergency_stop")) or summary["emergency_stop"]
    st["camera_enabled"] = summary["camera_enabled"]
    st["camera_online"] = summary["camera_online"]
    st["camera_status"] = summary["camera_status"]
    st["ultrasonic_enabled"] = summary["ultrasonic_enabled"]
    st["ultrasonic_online"] = summary["ultrasonic_online"]
    st["mode"] = summary["mode"]
    st["simulated"] = summary["simulated"]
    st["label"] = summary["label"]
    return st


def _build_navigation_payload() -> Dict[str, Any]:
    """Builds AI perception payload without ever leaking raw camera frame bytes."""
    vision = get_live_vision_state()
    nav = simulator.get_navigation()
    nav["camera_live"] = vision["camera_live"]
    nav["camera_backend"] = vision.get("camera_backend")
    if vision["camera_live"] and not vision["simulated"] and vision.get("decision"):
        nav["decision"] = vision["decision"]
        nav["detections"] = vision.get("detections", [])
        nav["fps"] = vision.get("fps", nav.get("fps", 0.0))
        nav["inference_latency_ms"] = vision.get("inference_latency_ms", nav.get("inference_latency_ms", 0.0))
        nav["camera_online"] = True
        nav["model_loaded"] = vision.get("model_loaded", False)
        nav["simulated"] = False
        nav["label"] = "LIVE PI CAMERA"
    return nav


# ---------------------------------------------------------------------------
# Background WebSocket Telemetry Emitter
# ---------------------------------------------------------------------------

def _background_telemetry_worker():
    """Periodically broadcasts fresh telemetry to connected WebSocket clients."""
    global _last_vision_broadcast_live
    while True:
        time.sleep(1.0)
        try:
            with app.app_context():
                status = _build_enriched_status()
                telemetry = simulator.get_telemetry()
                navigation = _build_navigation_payload()
                auto_mode = simulator.get_auto_mode()

                socketio.emit("telemetry_update", telemetry)
                socketio.emit("status_update", status)
                socketio.emit("navigation_update", navigation)
                socketio.emit("auto_mode_update", auto_mode)
                socketio.emit("destination_auto_update", simulator.get_destination_auto())

                vision = get_live_vision_state()
                with _live_vision_lock:
                    prev_live = _last_vision_broadcast_live
                    if prev_live and not vision["camera_live"]:
                        _last_vision_broadcast_live = False
                        should_emit_offline = True
                    else:
                        should_emit_offline = False
                if should_emit_offline:
                    socketio.emit("vision_frame_update", vision)

                ultra_live = get_live_ultrasonic_state()
                with _live_ultrasonic_lock:
                    prev_ultra = _last_ultrasonic_broadcast_online
                    if prev_ultra and not ultra_live["online"]:
                        _last_ultrasonic_broadcast_online = False
                        should_emit_ultra_offline = True
                    else:
                        should_emit_ultra_offline = False
                if should_emit_ultra_offline:
                    socketio.emit("ultrasonic_telemetry_update", ultra_live)
        except Exception as e:
            logger.debug(f"Telemetry broadcast tick: {e}")


telemetry_thread = threading.Thread(
    target=_background_telemetry_worker,
    name="TelemetryBroadcastWorker",
    daemon=True,
)
telemetry_thread.start()


# ---------------------------------------------------------------------------
# REST API Endpoints
# ---------------------------------------------------------------------------

@app.route("/api/health", methods=["GET"])
def get_health():
    """Health check endpoint reporting live backend & robot hardware state."""
    summary = get_robot_hardware_summary()
    return jsonify({
        "status": "ok",
        "service": "spotmicro-control-backend",
        "mode": summary["mode"],
        "robot_connected": summary["robot_connected"],
        "hardware_enabled": summary["hardware_enabled"],
        "hardware_ready": summary["hardware_ready"],
        "hardware_active": summary["hardware_active"],
        "safety_state": summary["safety_state"],
        "emergency_stop": summary["emergency_stop"],
        "timestamp": time.time(),
    })


@app.route("/api/status", methods=["GET"])
def get_status():
    """Returns high-level system overview status."""
    return jsonify(_build_enriched_status())


@app.route("/api/telemetry", methods=["GET"])
def get_telemetry():
    """Returns detailed sensor telemetry (ultrasonic, IMU, battery)."""
    return jsonify(simulator.get_telemetry())


@app.route("/api/navigation", methods=["GET"])
def get_navigation():
    """Returns AI perception, detections, and current navigation decision."""
    return jsonify(_build_navigation_payload())


@app.route("/api/vision/live", methods=["GET"])
@require_operator_token
def get_live_vision():
    """Returns latest authenticated Raspberry Pi camera frame & perception state."""
    return jsonify(get_live_vision_state())


@app.route("/api/telemetry/live", methods=["GET"])
@require_operator_token
def get_live_telemetry():
    """Returns latest authenticated Raspberry Pi four-direction ultrasonic sensor telemetry."""
    return jsonify(get_live_ultrasonic_state())


@app.route("/api/commands", methods=["POST"])
@require_operator_token
@rate_limit("commands", max_requests=5, window_seconds=1.0)
def post_command():
    """
    Receives manual movement or posture command.
    Request body: {"command": "forward", "duration": 1.0, "speed": 1.0}
    """
    data = request.get_json(silent=True)
    if not data or not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON body"}), 400

    cmd = data.get("command")
    if not cmd or not isinstance(cmd, str):
        return jsonify({"error": "Missing or invalid 'command' string in request"}), 400

    valid, duration, speed, err_msg = validate_command_parameters(
        data.get("duration", 1.0), data.get("speed", 1.0)
    )
    if not valid:
        return jsonify({"error": err_msg}), 400

    success, msg = simulator.execute_command(command=cmd, duration_s=duration, speed=speed)

    if not success:
        return jsonify({
            "status": "rejected",
            "command": cmd,
            "reason": msg,
            "mode": "simulation",
        }), 400

    summary = get_robot_hardware_summary()
    robot_online = summary["robot_connected"]

    # Broadcast updated status immediately over WebSocket
    updated_status = _build_enriched_status()
    socketio.emit("status_update", updated_status)
    socketio.emit("command_executed", {
        "command": cmd,
        "message": msg,
        "robot_connected": robot_online,
        "hardware_active": summary["hardware_active"],
        "mode": summary["mode"],
        "timestamp": time.time(),
    })

    return jsonify({
        "status": "ok",
        "command": cmd,
        "message": msg,
        "mode": summary["mode"],
        "acknowledged": True,
        "robot_connected": robot_online,
        "hardware_enabled": summary["hardware_enabled"],
        "hardware_ready": summary["hardware_ready"],
        "hardware_active": summary["hardware_active"],
        "safety_state": summary["safety_state"],
        "robot_delivery": "forwarded" if robot_online else "unavailable",
        "robot_executed": robot_online,
        "timestamp": time.time(),
    })


@app.route("/api/emergency-stop", methods=["POST"])
@require_operator_token
def post_emergency_stop():
    """Immediately triggers Emergency Stop, halting simulated and robot hardware motion."""
    msg = simulator.trigger_emergency_stop()
    updated_status = _build_enriched_status()
    auto_status = simulator.get_auto_mode()
    dest_status = simulator.get_destination_auto()
    robot_online = updated_status["robot_connected"]

    socketio.emit("emergency_stop_triggered", {
        "message": msg,
        "robot_connected": robot_online,
        "hardware_active": False,
        "safety_state": "ESTOP",
        "emergency_stop": True,
        "timestamp": time.time(),
    })
    socketio.emit("status_update", updated_status)
    socketio.emit("auto_mode_update", auto_status)
    socketio.emit("destination_auto_update", dest_status)

    return jsonify({
        "status": "ok",
        "emergency_stop": True,
        "message": msg,
        "mode": updated_status["mode"],
        "robot_connected": robot_online,
        "hardware_enabled": updated_status["hardware_enabled"],
        "hardware_ready": updated_status["hardware_ready"],
        "hardware_active": False,
        "safety_state": "ESTOP",
        "robot_delivery": "forwarded" if robot_online else "unavailable",
        "auto_mode": auto_status,
        "destination_auto": dest_status,
    })


@app.route("/api/reset-emergency-stop", methods=["POST"])
@require_operator_token
@rate_limit("reset_estop", max_requests=1, window_seconds=3.0)
def post_reset_emergency_stop():
    """Clears the Emergency Stop lock. Does NOT trigger automatic movement."""
    msg = simulator.reset_emergency_stop()
    updated_status = _build_enriched_status()
    auto_status = simulator.get_auto_mode()
    dest_status = simulator.get_destination_auto()
    robot_online = updated_status["robot_connected"]

    socketio.emit("status_update", updated_status)
    socketio.emit("auto_mode_update", auto_status)
    socketio.emit("destination_auto_update", dest_status)
    socketio.emit("emergency_stop_reset", {
        "message": msg,
        "robot_connected": robot_online,
        "hardware_active": updated_status["hardware_active"],
        "safety_state": updated_status["safety_state"],
        "timestamp": time.time(),
    })

    return jsonify({
        "status": "ok",
        "emergency_stop": False,
        "message": msg,
        "mode": updated_status["mode"],
        "robot_connected": robot_online,
        "hardware_enabled": updated_status["hardware_enabled"],
        "hardware_ready": updated_status["hardware_ready"],
        "hardware_active": updated_status["hardware_active"],
        "safety_state": updated_status["safety_state"],
        "auto_mode": auto_status,
        "destination_auto": dest_status,
    })


@app.route("/api/simulation/scenario", methods=["POST"])
@require_operator_token
def post_simulation_scenario():
    """
    Selects active simulation scenario for interactive testing.
    Request body: {"scenario": "person_ahead"}
    """
    data = request.get_json(silent=True)
    if not data or not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON body"}), 400

    scen = data.get("scenario")
    if not scen or not isinstance(scen, str):
        return jsonify({"error": "Missing 'scenario' key in request"}), 400

    success = simulator.apply_scenario(scen)
    if not success:
        return jsonify({
            "error": f"Unknown scenario '{scen}'. Available: {list(simulator.SCENARIOS.keys())}"
        }), 400

    # Broadcast updates immediately
    auto_status = simulator.get_auto_mode()
    dest_status = simulator.get_destination_auto()
    socketio.emit("telemetry_update", simulator.get_telemetry())
    socketio.emit("navigation_update", simulator.get_navigation())
    socketio.emit("status_update", simulator.get_status())
    socketio.emit("auto_mode_update", auto_status)
    socketio.emit("destination_auto_update", dest_status)

    return jsonify({
        "status": "ok",
        "active_scenario": scen,
        "scenario_info": simulator.SCENARIOS.get(scen),
        "auto_mode": auto_status,
        "destination_auto": dest_status,
    })


# ---------------------------------------------------------------------------
# Auto Mode REST API Endpoints (Free Auto)
# ---------------------------------------------------------------------------

@app.route("/api/auto-mode", methods=["GET"])
def get_auto_mode():
    """Returns current Auto Mode state machine and safety telemetry."""
    return jsonify(simulator.get_auto_mode())


@app.route("/api/auto-mode/enable", methods=["POST"])
@require_operator_token
@rate_limit("auto_mode", max_requests=5, window_seconds=5.0)
def post_auto_mode_enable():
    """Enables autonomous mode if Emergency Stop is disengaged and system is safe."""
    success, msg, auto_status = simulator.enable_auto_mode()
    if not success:
        return jsonify({
            "status": "rejected",
            "reason": msg,
            "mode": "simulation",
            **auto_status,
        }), 400

    socketio.emit("auto_mode_update", auto_status)
    socketio.emit("destination_auto_update", simulator.get_destination_auto())
    socketio.emit("status_update", simulator.get_status())
    socketio.emit("navigation_update", simulator.get_navigation())

    return jsonify({
        "status": "ok",
        "message": msg,
        "mode": "simulation",
        **auto_status,
    })


@app.route("/api/auto-mode/disable", methods=["POST"])
@require_operator_token
def post_auto_mode_disable():
    """Disables autonomous mode and commands immediate STOP."""
    success, msg, auto_status = simulator.disable_auto_mode()

    socketio.emit("auto_mode_update", auto_status)
    socketio.emit("destination_auto_update", simulator.get_destination_auto())
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok",
        "message": msg,
        "mode": "simulation",
        **auto_status,
    })


@app.route("/api/auto-mode/scenario", methods=["POST"])
@require_operator_token
def post_auto_mode_scenario():
    """
    Selects active simulation scenario specifically for Auto Mode verification.
    Request body: {"scenario": "obstacle_front"}
    Supported: nominal, obstacle_front, obstacle_left, obstacle_right, person_center, stairs_ahead, sensor_failure
    """
    data = request.get_json(silent=True)
    if not data or not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON body"}), 400

    scen = data.get("scenario")
    if not scen or not isinstance(scen, str):
        return jsonify({"error": "Missing 'scenario' key in request"}), 400

    success = simulator.apply_scenario(scen)
    if not success:
        return jsonify({
            "error": f"Unknown scenario '{scen}'. Available: {list(simulator.SCENARIOS.keys())}"
        }), 400

    auto_status = simulator.get_auto_mode()
    dest_status = simulator.get_destination_auto()
    socketio.emit("auto_mode_update", auto_status)
    socketio.emit("destination_auto_update", dest_status)
    socketio.emit("telemetry_update", simulator.get_telemetry())
    socketio.emit("navigation_update", simulator.get_navigation())
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok",
        "active_scenario": scen,
        "scenario_info": simulator.SCENARIOS.get(scen),
        **auto_status,
    })


# ---------------------------------------------------------------------------
# Destination Auto Mode REST API Endpoints
# ---------------------------------------------------------------------------

@app.route("/api/destinations", methods=["GET"])
def get_destinations():
    """Returns list of available simulated destinations."""
    return jsonify({"destinations": simulator.get_destinations()})


@app.route("/api/destination-auto", methods=["GET"])
def get_destination_auto():
    """Returns current Destination Auto state machine, route, and position."""
    return jsonify(simulator.get_destination_auto())


@app.route("/api/destination-auto/enable", methods=["POST"])
@require_operator_token
@rate_limit("destination_auto", max_requests=5, window_seconds=5.0)
def post_destination_auto_enable():
    """Enables Destination Auto Mode (stops Free Auto if running)."""
    success, msg, dest_status = simulator.enable_destination_auto()
    if not success:
        return jsonify({
            "status": "rejected",
            "reason": msg,
            "mode": "simulation",
            **dest_status,
        }), 400

    socketio.emit("destination_auto_update", dest_status)
    socketio.emit("auto_mode_update", simulator.get_auto_mode())
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok",
        "message": msg,
        "mode": "simulation",
        **dest_status,
    })


@app.route("/api/destination-auto/disable", methods=["POST"])
@require_operator_token
def post_destination_auto_disable():
    """Disables Destination Auto Mode and commands immediate STOP."""
    success, msg, dest_status = simulator.disable_destination_auto()

    socketio.emit("destination_auto_update", dest_status)
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok",
        "message": msg,
        "mode": "simulation",
        **dest_status,
    })


@app.route("/api/destination-auto/destination", methods=["POST"])
@require_operator_token
@rate_limit("destination", max_requests=5, window_seconds=5.0)
def post_destination_auto_destination():
    """
    Selects a target destination by coordinates or legacy destination_id.
    Request body:
        Coordinates: {"x": 8.4, "y": 6.2, "name": "Target A", "plan_route": false}
        Legacy ID:   {"destination_id": "KITCHEN", "plan_route": true}
    """
    data = request.get_json(silent=True) or {}

    if "x" in data and "y" in data:
        name = data.get("name")
        plan_route = bool(data.get("plan_route", False))
        success, msg, dest_status = simulator.set_destination_coordinates(
            data["x"], data["y"], name=name, plan_route=plan_route
        )
    elif "destination_id" in data:
        dest_id = data.get("destination_id")
        if not dest_id or not isinstance(dest_id, str):
            return jsonify({"error": "Missing or invalid 'destination_id' string"}), 400
        plan_route = bool(data.get("plan_route", True))
        success, msg, dest_status = simulator.select_destination(dest_id, plan_route=plan_route)
    else:
        return jsonify({"error": "Request must contain either ('x', 'y') coordinates or 'destination_id'"}), 400

    if not success:
        return jsonify({"error": msg, **dest_status}), 400

    socketio.emit("destination_auto_update", dest_status)
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok",
        "message": msg,
        "mode": "simulation",
        **dest_status,
    })


@app.route("/api/destination-auto/clear", methods=["POST"])
@require_operator_token
def post_destination_auto_clear():
    """Clears current destination, planned route, and resets state to IDLE."""
    success, msg, dest_status = simulator.clear_destination()
    socketio.emit("destination_auto_update", dest_status)
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok" if success else "rejected",
        "message": msg,
        "mode": "simulation",
        **dest_status,
    })


@app.route("/api/destination-auto/route", methods=["GET"])
def get_destination_auto_route():
    """Returns planned route for currently selected destination or computes it."""
    dest_status = simulator.get_destination_auto()
    route = dest_status.get("route")
    if not route:
        success, msg, updated = simulator.plan_route_for_current()
        if not success:
            return jsonify({"error": msg, "route": None}), 400
        dest_status = updated
        socketio.emit("destination_auto_update", dest_status)

    return jsonify({
        "status": "ok",
        "route": dest_status.get("route"),
        "destination": dest_status.get("destination"),
        "current_position": dest_status.get("current_position"),
        "distance_remaining": dest_status.get("distance_remaining"),
        "total_distance": dest_status.get("route", {}).get("total_distance") if dest_status.get("route") else 0.0,
        "mode": "simulation",
    })


@app.route("/api/destination-auto/start", methods=["POST"])
@require_operator_token
def post_destination_auto_start():
    """Starts active destination navigation toward waypoints."""
    success, msg, dest_status = simulator.start_destination_navigation()
    if not success:
        return jsonify({
            "status": "rejected",
            "reason": msg,
            "mode": "simulation",
            **dest_status,
        }), 400

    socketio.emit("destination_auto_update", dest_status)
    socketio.emit("auto_mode_update", simulator.get_auto_mode())
    socketio.emit("status_update", simulator.get_status())
    socketio.emit("navigation_update", simulator.get_navigation())

    return jsonify({
        "status": "ok",
        "message": msg,
        "mode": "simulation",
        **dest_status,
    })


@app.route("/api/destination-auto/stop", methods=["POST"])
@require_operator_token
def post_destination_auto_stop():
    """Stops active destination navigation."""
    success, msg, dest_status = simulator.stop_destination_navigation()

    socketio.emit("destination_auto_update", dest_status)
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok",
        "message": msg,
        "mode": "simulation",
        **dest_status,
    })


@app.route("/api/destination-auto/scenario", methods=["POST"])
@require_operator_token
def post_destination_auto_scenario():
    """
    Selects active simulation scenario specifically for Destination Auto verification.
    Request body: {"scenario": "destination_obstacle_front"}
    """
    data = request.get_json(silent=True) or {}
    scen = data.get("scenario")
    if not scen or not isinstance(scen, str):
        return jsonify({"error": "Missing 'scenario' key in request"}), 400

    success, msg, dest_status = simulator.set_destination_scenario(scen)
    if not success:
        return jsonify({
            "error": msg,
            "available": [k for k in simulator.SCENARIOS.keys() if k.startswith("destination_")],
        }), 400

    socketio.emit("destination_auto_update", dest_status)
    socketio.emit("auto_mode_update", simulator.get_auto_mode())
    socketio.emit("telemetry_update", simulator.get_telemetry())
    socketio.emit("navigation_update", simulator.get_navigation())
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok",
        "message": msg,
        "active_scenario": scen,
        "mode": "simulation",
        **dest_status,
    })


@app.route("/api/config", methods=["GET"])
def get_config():
    """Returns dashboard and safety configurations."""
    summary = get_robot_hardware_summary()
    return jsonify({
        "mode": summary["mode"],
        "robot_connected": summary["robot_connected"],
        "hardware_enabled": summary["hardware_enabled"],
        "hardware_ready": summary["hardware_ready"],
        "hardware_active": summary["hardware_active"],
        "safety_state": summary["safety_state"],
        "allowed_commands": list(simulator.ALLOWED_COMMANDS),
        "command_timeout_s": simulator.state.command_timeout_s,
        "available_scenarios": [
            {"key": k, "name": v["name"], "description": v["description"]}
            for k, v in simulator.SCENARIOS.items()
        ],
        "safety_rules": [
            "Hardware operations strictly decoupled unless Pi Robot Agent reports safe ready hardware.",
            "Emergency Stop has top priority over all movements.",
            "Missing sensor readings never imply a clear path.",
            "Unverified reverse movement is blocked.",
            "Automatic stair climbing is disabled.",
        ],
        "simulated": summary["simulated"],
        "label": summary["label"],
    })


@app.route("/api/logs", methods=["GET"])
def get_logs():
    """Returns recent log entries."""
    valid, limit, err = validate_logs_limit(request.args.get("limit"))
    if not valid:
        return jsonify({"error": err}), 400
    return jsonify({
        "logs": simulator.get_logs(limit=limit),
        "total": len(simulator.logs),
    })


# ---------------------------------------------------------------------------
# WebSocket Event Handlers
# ---------------------------------------------------------------------------

@socketio.on("connect")
def handle_connect(auth=None):
    """Sends current full telemetry snapshot upon client connection if authenticated."""
    if not authenticate_socket_connection(auth):
        logger.warning("Rejected unauthenticated WebSocket connection attempt.")
        from flask_socketio import ConnectionRefusedError
        raise ConnectionRefusedError("Authentication required")

    sid = getattr(request, "sid", None)
    if sid:
        with _robot_agents_lock:
            _authenticated_sessions.add(sid)
        if auth and isinstance(auth, dict) and auth.get("client_type") == "robot_agent":
            register_robot_agent_session(sid)

    logger.info("WebSocket client connected.")
    emit("status_update", _build_enriched_status())
    emit("telemetry_update", simulator.get_telemetry())
    emit("navigation_update", simulator.get_navigation())
    emit("auto_mode_update", simulator.get_auto_mode())
    emit("destination_auto_update", simulator.get_destination_auto())
    emit("vision_frame_update", get_live_vision_state())
    emit("ultrasonic_telemetry_update", get_live_ultrasonic_state())


@socketio.on("disconnect")
def handle_disconnect():
    """Handles WebSocket client disconnection."""
    sid = getattr(request, "sid", None)
    removed_agent = False
    if sid:
        removed_agent = unregister_robot_agent_session(sid)
        with _robot_agents_lock:
            _authenticated_sessions.discard(sid)
    if removed_agent:
        if not is_robot_agent_connected():
            clear_live_vision_frame()
            clear_live_ultrasonic_telemetry()
        socketio.emit("status_update", _build_enriched_status())
        socketio.emit("vision_frame_update", get_live_vision_state())
        socketio.emit("ultrasonic_telemetry_update", get_live_ultrasonic_state())
    logger.info("WebSocket client disconnected.")


@socketio.on("register_robot_agent")
def handle_register_robot_agent(data=None):
    """Explicitly registers the calling socket session as a Robot Agent."""
    sid = getattr(request, "sid", None)
    if not sid:
        return

    is_authenticated = False
    with _robot_agents_lock:
        is_authenticated = sid in _authenticated_sessions

    # Allow explicit token verification in payload if provided
    if not is_authenticated and data and isinstance(data, dict) and "token" in data:
        if verify_operator_token(data.get("token")):
            with _robot_agents_lock:
                _authenticated_sessions.add(sid)
            is_authenticated = True

    if not is_authenticated:
        logger.warning(f"Rejected unauthenticated robot agent registration attempt for sid: {sid}")
        emit("registration_error", {"error": "Authentication required", "status": "rejected"})
        return

    register_robot_agent_session(sid, data)
    enriched = _build_enriched_status()
    emit("robot_agent_registered", {"status": "registered", "sid": sid, "timestamp": time.time()})
    socketio.emit("status_update", enriched)


@socketio.on("robot_hardware_status")
def handle_robot_hardware_status(data=None):
    """Receives periodic or event-driven hardware status telemetry from an authenticated Robot Agent."""
    sid = getattr(request, "sid", None)
    if not sid:
        return

    if not is_session_authenticated(sid):
        logger.warning(f"Rejected unauthenticated robot_hardware_status update for sid: {sid}")
        emit("registration_error", {"error": "Authentication required", "status": "rejected"})
        return

    if not update_robot_agent_status(sid, data):
        register_robot_agent_session(sid, data)

    socketio.emit("status_update", _build_enriched_status())


@socketio.on("robot_camera_frame")
def handle_robot_camera_frame(data=None):
    """Receives throttled JPEG camera frames and perception from an authenticated Robot Agent."""
    sid = getattr(request, "sid", None)
    if not sid:
        return

    if not is_session_authenticated(sid):
        logger.warning(f"Rejected unauthenticated robot_camera_frame for sid: {sid}")
        emit("registration_error", {"error": "Authentication required", "status": "rejected"})
        return

    if not is_robot_agent_connected():
        register_robot_agent_session(sid)

    ok, err = update_live_vision_frame(sid, data)
    if not ok:
        logger.debug(f"Rejected malformed camera frame from sid {sid}: {err}")
        return

    socketio.emit("vision_frame_update", get_live_vision_state())


@socketio.on("robot_ultrasonic_telemetry")
def handle_robot_ultrasonic_telemetry(data=None):
    """Receives validated 4-direction HC-SR04 telemetry from an authenticated Robot Agent."""
    sid = getattr(request, "sid", None)
    if not sid:
        return

    if not is_session_authenticated(sid):
        logger.warning(f"Rejected unauthenticated robot_ultrasonic_telemetry for sid: {sid}")
        emit("registration_error", {"error": "Authentication required", "status": "rejected"})
        return

    if not is_robot_agent_connected():
        register_robot_agent_session(sid)

    ok, err = update_live_ultrasonic_telemetry(sid, data)
    if not ok:
        logger.debug(f"Rejected invalid ultrasonic telemetry from sid {sid}: {err}")
        return

    live_state = get_live_ultrasonic_state()
    update_robot_agent_status(
        sid,
        {
            "ultrasonic_enabled": True,
            "ultrasonic_online": live_state["online"],
        },
    )
    socketio.emit("ultrasonic_telemetry_update", live_state)


@socketio.on("ping_server")
def handle_ping(data):
    """Responds to client ping with pong and timestamp, updating agent hardware heartbeat if present."""
    sid = getattr(request, "sid", None)
    if sid and isinstance(data, dict) and (_HARDWARE_STATUS_KEYS & set(data.keys())):
        update_robot_agent_status(sid, data)
    emit("pong_server", {"server_time": time.time(), "client_data": data})


# ---------------------------------------------------------------------------
# Server Launcher
# ---------------------------------------------------------------------------

def run_server(
    host: str | None = None,
    port: int | None = None,
    debug: bool | None = None,
):
    """Starts the Flask-SocketIO server."""
    if host is None:
        host = os.environ.get("HOST", "0.0.0.0" if (os.environ.get("RENDER") or os.environ.get("PORT")) else "127.0.0.1")
    if port is None:
        port = int(os.environ.get("PORT", 5000))
    if debug is None:
        debug = os.environ.get("DEBUG", "False").lower() in ("1", "true", "yes")

    logger.info(f"Starting SpotMicro Control Server on http://{host}:{port} (Simulation Mode)")
    socketio.run(app, host=host, port=port, debug=debug, allow_unsafe_werkzeug=True)


if __name__ == "__main__":
    run_server()
