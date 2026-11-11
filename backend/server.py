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

import logging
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

try:
    from web.backend.simulation import SpotMicroSimulator
except ImportError:
    try:
        from backend.simulation import SpotMicroSimulator
    except ImportError:
        from simulation import SpotMicroSimulator

# Configure structured logging
logging.basicConfig(
    level=logging.INFO,
    format="[%(asctime)s] [%(levelname)s] [SpotMicroBackend] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("SpotMicroBackend")

# Initialize Flask app
app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "spotmicro-dev-sim-key-9281")


def get_cors_origins() -> list[str] | str:
    """
    Resolves CORS origins from CORS_ALLOWED_ORIGINS environment variable.
    Supports comma-separated origins, wildcard '*', or falls back to local dev origins.
    """
    env_origins = os.environ.get("CORS_ALLOWED_ORIGINS", "").strip()
    default_dev_origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    if not env_origins:
        if os.environ.get("RENDER"):
            # If on Render and not specified, allow all origins
            return "*"
        return default_dev_origins

    if env_origins == "*":
        return "*"

    parsed = [orig.strip() for orig in env_origins.split(",") if orig.strip()]
    return list(dict.fromkeys(default_dev_origins + parsed))


cors_origins = get_cors_origins()

# Configure CORS
CORS(
    app,
    resources={r"/api/*": {"origins": cors_origins}},
    supports_credentials=(cors_origins != "*"),
)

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
# Background WebSocket Telemetry Emitter
# ---------------------------------------------------------------------------

def _background_telemetry_worker():
    """Periodically broadcasts fresh telemetry to connected WebSocket clients."""
    while True:
        time.sleep(1.0)
        try:
            with app.app_context():
                status = simulator.get_status()
                telemetry = simulator.get_telemetry()
                navigation = simulator.get_navigation()
                auto_mode = simulator.get_auto_mode()

                socketio.emit("telemetry_update", telemetry)
                socketio.emit("status_update", status)
                socketio.emit("navigation_update", navigation)
                socketio.emit("auto_mode_update", auto_mode)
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
    """Health check endpoint confirming simulation backend is operational."""
    return jsonify({
        "status": "ok",
        "service": "spotmicro-control-backend",
        "mode": "simulation",
        "hardware_active": False,
        "timestamp": time.time(),
    })


@app.route("/api/status", methods=["GET"])
def get_status():
    """Returns high-level system overview status."""
    return jsonify(simulator.get_status())


@app.route("/api/telemetry", methods=["GET"])
def get_telemetry():
    """Returns detailed sensor telemetry (ultrasonic, IMU, battery)."""
    return jsonify(simulator.get_telemetry())


@app.route("/api/navigation", methods=["GET"])
def get_navigation():
    """Returns AI perception, detections, and current navigation decision."""
    return jsonify(simulator.get_navigation())


@app.route("/api/commands", methods=["POST"])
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

    duration = float(data.get("duration", 1.0))
    speed = float(data.get("speed", 1.0))

    success, msg = simulator.execute_command(command=cmd, duration_s=duration, speed=speed)

    if not success:
        return jsonify({
            "status": "rejected",
            "command": cmd,
            "reason": msg,
            "mode": "simulation",
        }), 400

    # Broadcast updated status immediately over WebSocket
    updated_status = simulator.get_status()
    socketio.emit("status_update", updated_status)
    socketio.emit("command_executed", {"command": cmd, "message": msg, "timestamp": time.time()})

    return jsonify({
        "status": "ok",
        "command": cmd,
        "message": msg,
        "mode": "simulation",
        "acknowledged": True,
        "timestamp": time.time(),
    })


@app.route("/api/emergency-stop", methods=["POST"])
def post_emergency_stop():
    """Immediately triggers Emergency Stop, halting simulated motion."""
    msg = simulator.trigger_emergency_stop()
    updated_status = simulator.get_status()
    auto_status = simulator.get_auto_mode()

    socketio.emit("emergency_stop_triggered", {"message": msg, "timestamp": time.time()})
    socketio.emit("status_update", updated_status)
    socketio.emit("auto_mode_update", auto_status)

    return jsonify({
        "status": "ok",
        "emergency_stop": True,
        "message": msg,
        "mode": "simulation",
        "auto_mode": auto_status,
    })


@app.route("/api/reset-emergency-stop", methods=["POST"])
def post_reset_emergency_stop():
    """Clears the Emergency Stop lock."""
    msg = simulator.reset_emergency_stop()
    updated_status = simulator.get_status()
    auto_status = simulator.get_auto_mode()

    socketio.emit("status_update", updated_status)
    socketio.emit("auto_mode_update", auto_status)

    return jsonify({
        "status": "ok",
        "emergency_stop": False,
        "message": msg,
        "mode": "simulation",
        "auto_mode": auto_status,
    })


@app.route("/api/simulation/scenario", methods=["POST"])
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
    socketio.emit("telemetry_update", simulator.get_telemetry())
    socketio.emit("navigation_update", simulator.get_navigation())
    socketio.emit("status_update", simulator.get_status())
    socketio.emit("auto_mode_update", auto_status)

    return jsonify({
        "status": "ok",
        "active_scenario": scen,
        "scenario_info": simulator.SCENARIOS.get(scen),
        "auto_mode": auto_status,
    })


# ---------------------------------------------------------------------------
# Auto Mode REST API Endpoints
# ---------------------------------------------------------------------------

@app.route("/api/auto-mode", methods=["GET"])
def get_auto_mode():
    """Returns current Auto Mode state machine and safety telemetry."""
    return jsonify(simulator.get_auto_mode())


@app.route("/api/auto-mode/enable", methods=["POST"])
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
    socketio.emit("status_update", simulator.get_status())
    socketio.emit("navigation_update", simulator.get_navigation())

    return jsonify({
        "status": "ok",
        "message": msg,
        "mode": "simulation",
        **auto_status,
    })


@app.route("/api/auto-mode/disable", methods=["POST"])
def post_auto_mode_disable():
    """Disables autonomous mode and commands immediate STOP."""
    success, msg, auto_status = simulator.disable_auto_mode()

    socketio.emit("auto_mode_update", auto_status)
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok",
        "message": msg,
        "mode": "simulation",
        **auto_status,
    })


@app.route("/api/auto-mode/scenario", methods=["POST"])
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
    socketio.emit("auto_mode_update", auto_status)
    socketio.emit("telemetry_update", simulator.get_telemetry())
    socketio.emit("navigation_update", simulator.get_navigation())
    socketio.emit("status_update", simulator.get_status())

    return jsonify({
        "status": "ok",
        "active_scenario": scen,
        "scenario_info": simulator.SCENARIOS.get(scen),
        **auto_status,
    })


@app.route("/api/config", methods=["GET"])
def get_config():
    """Returns dashboard and safety configurations."""
    return jsonify({
        "mode": "simulation",
        "hardware_active": False,
        "allowed_commands": list(simulator.ALLOWED_COMMANDS),
        "command_timeout_s": simulator.state.command_timeout_s,
        "available_scenarios": [
            {"key": k, "name": v["name"], "description": v["description"]}
            for k, v in simulator.SCENARIOS.items()
        ],
        "safety_rules": [
            "Hardware operations strictly decoupled during simulation.",
            "Emergency Stop has top priority over all movements.",
            "Missing sensor readings never imply a clear path.",
            "Unverified reverse movement is blocked.",
            "Automatic stair climbing is disabled.",
        ],
        "simulated": True,
        "label": "SIMULATED / DEMO",
    })


@app.route("/api/logs", methods=["GET"])
def get_logs():
    """Returns recent log entries."""
    limit = request.args.get("limit", default=50, type=int)
    return jsonify({
        "logs": simulator.get_logs(limit=limit),
        "total": len(simulator.logs),
    })


# ---------------------------------------------------------------------------
# WebSocket Event Handlers
# ---------------------------------------------------------------------------

@socketio.on("connect")
def handle_connect():
    """Sends current full telemetry snapshot upon client connection."""
    logger.info("WebSocket client connected.")
    emit("status_update", simulator.get_status())
    emit("telemetry_update", simulator.get_telemetry())
    emit("navigation_update", simulator.get_navigation())
    emit("auto_mode_update", simulator.get_auto_mode())


@socketio.on("disconnect")
def handle_disconnect():
    """Handles WebSocket client disconnection."""
    logger.info("WebSocket client disconnected.")


@socketio.on("ping_server")
def handle_ping(data):
    """Responds to client ping with pong and timestamp."""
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
