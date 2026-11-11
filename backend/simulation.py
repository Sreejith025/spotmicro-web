"""
SpotMicro Web Simulation Service (Stage 3)
==========================================
Deterministic simulation service providing realistic quadruped robot telemetry,
synthetic perception inputs, and safe command processing.

SAFETY RULES:
- Strictly software-only simulation: NEVER connects to physical PCA9685, GPIO,
  I2C, or physical servos.
- All sensor values are explicitly marked SIMULATED / DEMO.
- Feeds simulated sensor data through the authentic NavigationDecisionEngine
  from app/navigation.py so decision logic matches real behavior.
- Emergency Stop immediately overrides all movement.
"""

from __future__ import annotations

import logging
import math
import sys
import threading
import time
from collections import deque
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# Ensure relevant directories are in sys.path for both monorepo and standalone repo contexts
BACKEND_DIR = Path(__file__).resolve().parent
REPO_ROOT = BACKEND_DIR.parent
MONOREPO_ROOT = REPO_ROOT.parent

for p in (str(MONOREPO_ROOT), str(REPO_ROOT), str(BACKEND_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

# Guard against 'app' being shadowed by local app.py scripts
if 'app' in sys.modules:
    app_mod = sys.modules['app']
    if not hasattr(app_mod, '__path__'):
        del sys.modules['app']

try:
    from app.navigation import (
        BoundingBox,
        Detection,
        IMUReading,
        NavCommand,
        NavigationConfig,
        NavigationDecision,
        NavigationDecisionEngine,
        NavigationInput,
        UltrasonicReading,
        UltrasonicSensors,
    )
except ImportError:
    try:
        from web.backend.navigation import (
            BoundingBox,
            Detection,
            IMUReading,
            NavCommand,
            NavigationConfig,
            NavigationDecision,
            NavigationDecisionEngine,
            NavigationInput,
            UltrasonicReading,
            UltrasonicSensors,
        )
    except ImportError:
        try:
            from backend.navigation import (
                BoundingBox,
                Detection,
                IMUReading,
                NavCommand,
                NavigationConfig,
                NavigationDecision,
                NavigationDecisionEngine,
                NavigationInput,
                UltrasonicReading,
                UltrasonicSensors,
            )
        except ImportError:
            from navigation import (
                BoundingBox,
                Detection,
                IMUReading,
                NavCommand,
                NavigationConfig,
                NavigationDecision,
                NavigationDecisionEngine,
                NavigationInput,
                UltrasonicReading,
                UltrasonicSensors,
            )

logger = logging.getLogger("SpotMicroSimulation")


@dataclass
class SimulationState:
    """Complete simulation telemetry state."""
    connected: bool = True
    mode: str = "simulation"
    hardware_active: bool = False
    emergency_stop: bool = False

    current_posture: str = "stand"       # stand, sit, walking, stopped
    last_command: str = "stop"
    last_command_timestamp: float = field(default_factory=time.time)
    command_timeout_s: float = 2.0

    # Battery Telemetry (Simulated 2S LiPo 7.4V nominal)
    battery_voltage: float = 7.84
    battery_percentage: int = 86
    battery_status: str = "nominal"      # nominal, warning, critical

    # Current Simulation Scenario
    active_scenario: str = "nominal"

    # AI Model & Camera Simulation Status
    camera_online: bool = True
    model_loaded: bool = True
    inference_latency_ms: float = 21.5
    simulated_fps: float = 28.0

    # Sensor Telemetry
    ultrasonic_distances: Dict[str, Optional[float]] = field(default_factory=lambda: {
        "front": 125.0,
        "left": 75.0,
        "right": 80.0,
        "rear": 110.0,
    })
    ultrasonic_validity: Dict[str, bool] = field(default_factory=lambda: {
        "front": True,
        "left": True,
        "right": True,
        "rear": True,
    })

    imu_orientation: Dict[str, float] = field(default_factory=lambda: {
        "roll": 1.2,
        "pitch": -0.8,
        "heading": 182.4,
    })
    imu_stable: bool = True

    # Current AI Decision
    last_ai_decision: Dict[str, Any] = field(default_factory=lambda: {
        "command": "FORWARD",
        "reason": "Path verified clear: front ultrasonic and camera corridor show no hazards",
        "sub_action": None,
        "timestamp": time.time(),
    })
    current_detections: List[Dict[str, Any]] = field(default_factory=list)

    # Auto Mode State Machine
    auto_mode_enabled: bool = False
    auto_mode_state: str = "DISABLED"       # DISABLED, READY, ACTIVE, STOPPED, BLOCKED
    auto_ai_detection: bool = False
    auto_navigation: bool = False
    auto_movement_authority: bool = False
    auto_safety_state: str = "SAFE"         # SAFE, STOPPED, BLOCKED
    auto_current_command: str = "STOP"


class SpotMicroSimulator:
    """
    Simulation backend maintaining robot state, processing virtual movement,
    running authentic navigation decision cycles, and logging events.
    """

    ALLOWED_COMMANDS = {"forward", "backward", "left", "right", "stop", "stand", "sit"}

    SCENARIOS = {
        "nominal": {
            "name": "Nominal / Clear Path",
            "description": "Hallway clear, sensors fresh, normal battery -> FORWARD",
            "front_dist": 130.0,
            "left_dist": 75.0,
            "right_dist": 80.0,
            "rear_dist": 110.0,
            "roll": 1.2,
            "pitch": -0.8,
            "detections": [],
        },
        "obstacle_front": {
            "name": "Obstacle Directly Ahead",
            "description": "Obstacle at 25cm (<30cm critical threshold) -> Safety STOP",
            "front_dist": 25.0,
            "left_dist": 50.0,
            "right_dist": 50.0,
            "rear_dist": 90.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [
                {"class": "obstacle", "confidence": 0.88, "bbox": [0.35, 0.35, 0.65, 0.75]}
            ],
        },
        "obstacle_left": {
            "name": "Obstacle on Left",
            "description": "Front in caution zone (50cm), left flank blocked (20cm) -> AVOID_OBSTACLE (Right)",
            "front_dist": 50.0,
            "left_dist": 20.0,
            "right_dist": 85.0,
            "rear_dist": 90.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [
                {"class": "obstacle", "confidence": 0.85, "bbox": [0.10, 0.35, 0.40, 0.75]}
            ],
        },
        "obstacle_right": {
            "name": "Obstacle on Right",
            "description": "Front in caution zone (50cm), right flank blocked (20cm) -> AVOID_OBSTACLE (Left)",
            "front_dist": 50.0,
            "left_dist": 85.0,
            "right_dist": 20.0,
            "rear_dist": 90.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [
                {"class": "obstacle", "confidence": 0.85, "bbox": [0.60, 0.35, 0.90, 0.75]}
            ],
        },
        "person_center": {
            "name": "Person in Center Corridor",
            "description": "Pedestrian in intended center corridor -> Immediate Safety STOP",
            "front_dist": 120.0,
            "left_dist": 70.0,
            "right_dist": 75.0,
            "rear_dist": 110.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [
                {"class": "person", "confidence": 0.91, "bbox": [0.38, 0.22, 0.62, 0.88]}
            ],
        },
        "stairs_ahead": {
            "name": "Stairs Detected Ahead",
            "description": "Stairs in front path -> Stair climbing disabled safety STOP",
            "front_dist": 110.0,
            "left_dist": 70.0,
            "right_dist": 75.0,
            "rear_dist": 110.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [
                {"class": "stairs", "confidence": 0.89, "bbox": [0.32, 0.40, 0.68, 0.85]}
            ],
        },
        "sensor_failure": {
            "name": "Sensor Failure (Rule 9)",
            "description": "Front ultrasonic missing/disconnected -> WAIT (cannot verify clear path)",
            "front_dist": None,
            "left_dist": 70.0,
            "right_dist": 70.0,
            "rear_dist": 90.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [],
        },
        # Backwards-compatibility scenario aliases
        "person_ahead": {
            "name": "Person in Path",
            "description": "Pedestrian in center corridor -> Safety STOP",
            "front_dist": 140.0,
            "left_dist": 70.0,
            "right_dist": 75.0,
            "rear_dist": 110.0,
            "roll": 0.5,
            "pitch": 0.0,
            "detections": [
                {"class": "person", "confidence": 0.89, "bbox": [0.38, 0.22, 0.62, 0.88]}
            ],
        },
        "obstacle_center": {
            "name": "Center Obstacle",
            "description": "Obstacle at 45cm, right side clear -> AVOID_OBSTACLE (Right)",
            "front_dist": 48.0,
            "left_dist": 22.0,
            "right_dist": 78.0,
            "rear_dist": 95.0,
            "roll": 1.0,
            "pitch": -1.2,
            "detections": [
                {"class": "obstacle", "confidence": 0.82, "bbox": [0.32, 0.35, 0.68, 0.78]}
            ],
        },
        "tilt_hazard": {
            "name": "Severe Tilt / Tipping",
            "description": "Roll at 26 degrees -> Emergency STOP",
            "front_dist": 110.0,
            "left_dist": 60.0,
            "right_dist": 60.0,
            "rear_dist": 90.0,
            "roll": 26.5,
            "pitch": 3.0,
            "detections": [],
        },
        "sensor_fault": {
            "name": "Sensor Fault (Rule 9)",
            "description": "Front ultrasonic disconnected -> WAIT (cannot assume clear)",
            "front_dist": None,
            "left_dist": 70.0,
            "right_dist": 70.0,
            "rear_dist": 90.0,
            "roll": 0.8,
            "pitch": 0.2,
            "detections": [],
        },
        "both_blocked": {
            "name": "Both Sides Blocked",
            "description": "Front caution and lateral obstacles -> STOP",
            "front_dist": 42.0,
            "left_dist": 20.0,
            "right_dist": 18.0,
            "rear_dist": 80.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [
                {"class": "obstacle", "confidence": 0.85, "bbox": [0.3, 0.4, 0.7, 0.8]}
            ],
        },
    }

    def __init__(self):
        self.state = SimulationState()
        self._lock = threading.RLock()
        self.logs: deque = deque(maxlen=200)

        # Track last logged auto mode decision to avoid spamming circular buffer
        self._last_logged_auto_decision: Tuple[Optional[str], Optional[str]] = (None, None)
        self._last_logged_auto_time: float = 0.0

        # Initialize the authentic NavigationDecisionEngine
        nav_config = NavigationConfig(
            front_stop_distance_cm=30.0,
            front_caution_distance_cm=65.0,
            side_clearance_distance_cm=35.0,
            consecutive_frames_required=1,
            stop_hold_frames=0,
            require_front_ultrasonic=True,
            deadman_timeout_s=5.0,
        )
        self.nav_engine = NavigationDecisionEngine(nav_config)

        self._running = False
        self._sim_thread: Optional[threading.Thread] = None

        # Log system initialization
        self.add_log("system", "INFO", "SpotMicro Web Simulation Service initialized (Software-Only Mode).")
        self.add_log("safety", "NOTICE", "Hardware drivers are strictly decoupled. Simulation mode is ACTIVE.")

        # Apply initial scenario
        self.apply_scenario("nominal")

    def start(self):
        """Starts background periodic simulation ticker."""
        if self._running:
            return
        self._running = True
        self._sim_thread = threading.Thread(target=self._simulation_loop, name="SpotMicroSimLoop", daemon=True)
        self._sim_thread.start()
        logger.info("Simulation service ticker started.")

    def stop(self):
        """Stops background simulation ticker."""
        self._running = False
        if self._sim_thread is not None and self._sim_thread.is_alive():
            self._sim_thread.join(timeout=1.0)
        logger.info("Simulation service ticker stopped.")

    def add_log(self, category: str, level: str, message: str, metadata: Optional[Dict[str, Any]] = None):
        """Appends a structured event to the circular log buffer."""
        entry = {
            "id": int(time.time() * 1000),
            "timestamp": time.time(),
            "time_str": time.strftime("%H:%M:%S"),
            "category": category,
            "level": level,
            "message": message,
            "simulated": True,
            "metadata": metadata or {},
        }
        with self._lock:
            self.logs.append(entry)

    def apply_scenario(self, scenario_key: str) -> bool:
        """Applies deterministic mock telemetry scenario."""
        if scenario_key not in self.SCENARIOS:
            return False

        scen = self.SCENARIOS[scenario_key]
        now = time.time()

        with self._lock:
            self.state.active_scenario = scenario_key
            self.state.ultrasonic_distances = {
                "front": scen["front_dist"],
                "left": scen["left_dist"],
                "right": scen["right_dist"],
                "rear": scen["rear_dist"],
            }
            self.state.ultrasonic_validity = {
                "front": scen["front_dist"] is not None,
                "left": scen["left_dist"] is not None,
                "right": scen["right_dist"] is not None,
                "rear": scen["rear_dist"] is not None,
            }
            self.state.imu_orientation = {
                "roll": scen["roll"],
                "pitch": scen["pitch"],
                "heading": 182.4,
            }
            self.state.current_detections = scen["detections"]

        # Run decision engine on the scenario
        self._evaluate_navigation_decision()
        self._step_auto_mode()
        self.add_log("scenario", "INFO", f"Applied simulation scenario: {scen['name']} ({scen['description']})")
        return True

    def _evaluate_navigation_decision(self):
        """Feeds simulated sensors into the authentic NavigationDecisionEngine."""
        now = time.time()
        with self._lock:
            d_list = []
            for det_data in self.state.current_detections:
                try:
                    bx = det_data["bbox"]
                    bbox = BoundingBox(x_min=bx[0], y_min=bx[1], x_max=bx[2], y_max=bx[3])
                    d_list.append(Detection(class_name=det_data["class"], confidence=det_data["confidence"], bbox=bbox))
                except Exception as e:
                    logger.warning(f"Malformed simulated detection: {e}")

            front_d = self.state.ultrasonic_distances.get("front")
            left_d = self.state.ultrasonic_distances.get("left")
            right_d = self.state.ultrasonic_distances.get("right")
            rear_d = self.state.ultrasonic_distances.get("rear")

            sensors = UltrasonicSensors(
                front=UltrasonicReading(distance_cm=front_d, timestamp=now) if front_d is not None else None,
                left=UltrasonicReading(distance_cm=left_d, timestamp=now) if left_d is not None else None,
                right=UltrasonicReading(distance_cm=right_d, timestamp=now) if right_d is not None else None,
                rear=UltrasonicReading(distance_cm=rear_d, timestamp=now) if rear_d is not None else None,
            )

            roll = self.state.imu_orientation.get("roll")
            pitch = self.state.imu_orientation.get("pitch")
            heading = self.state.imu_orientation.get("heading")
            imu = IMUReading(roll=roll, pitch=pitch, yaw=heading, is_stable=self.state.imu_stable, timestamp=now)

            nav_input = NavigationInput(
                detections=d_list,
                ultrasonic=sensors,
                imu=imu,
                timestamp=now,
            )

            decision = self.nav_engine.decide(nav_input)

            self.state.last_ai_decision = {
                "command": decision.command.value,
                "reason": decision.reason,
                "sub_action": decision.sub_action,
                "timestamp": decision.timestamp,
                "telemetry": decision.telemetry,
            }

    def execute_command(self, command: str, duration_s: float = 1.0, speed: float = 1.0) -> Tuple[bool, str]:
        """
        Processes a high-level user command in simulation.
        Enforces safety rules: emergency stop, tilt limits, dead-man timeout.
        """
        cmd_clean = command.strip().lower()

        with self._lock:
            # 1. Reject unknown commands
            if cmd_clean not in self.ALLOWED_COMMANDS:
                err = f"Invalid command '{command}'. Allowed commands: {sorted(self.ALLOWED_COMMANDS)}"
                self.add_log("command", "ERROR", err)
                return False, err

            # 2. Check Emergency Stop
            if self.state.emergency_stop and cmd_clean != "stop":
                err = "Emergency Stop is active. Reset Emergency Stop before issuing movement commands."
                self.add_log("command", "WARNING", f"Blocked command '{cmd_clean}': {err}")
                return False, err

            # 3. Check Auto Mode authority (conflict prevention)
            if self.state.auto_mode_enabled and self.state.auto_mode_state == "ACTIVE":
                if cmd_clean != "stop":
                    err = "Auto Mode is ACTIVE with movement authority. Disable Auto Mode before sending manual commands."
                    self.add_log("command", "WARNING", f"Blocked manual command '{cmd_clean}': {err}")
                    return False, err

            # 4. Check simulated tilt safety
            roll = abs(self.state.imu_orientation.get("roll", 0.0))
            pitch = abs(self.state.imu_orientation.get("pitch", 0.0))
            if (roll > 20.0 or pitch > 20.0) and cmd_clean in ("forward", "backward", "left", "right"):
                err = f"Unsafe tilt detected (roll={roll:.1f}°, pitch={pitch:.1f}°). Movement rejected."
                self.add_log("safety", "ERROR", f"Blocked command '{cmd_clean}': {err}")
                return False, err

            # 5. Handle posture changes
            now = time.time()
            if cmd_clean == "stand":
                self.state.current_posture = "stand"
                self.state.last_command = "stand"
                self.state.last_command_timestamp = now
                self.add_log("command", "INFO", "Simulated SpotMicro: Transitioning to STAND posture.")
                return True, "SpotMicro standing (Simulated)"

            if cmd_clean == "sit":
                self.state.current_posture = "sit"
                self.state.last_command = "sit"
                self.state.last_command_timestamp = now
                self.add_log("command", "INFO", "Simulated SpotMicro: Transitioning to SIT posture.")
                return True, "SpotMicro sitting (Simulated)"

            if cmd_clean == "stop":
                self.state.current_posture = "stand"
                self.state.last_command = "stop"
                self.state.last_command_timestamp = now
                self.add_log("command", "INFO", "Command: STOP applied.")
                return True, "SpotMicro stopped (Simulated)"

            # 6. Locomotion commands (forward, backward, left, right)
            if self.state.current_posture == "sit":
                # Automatically stand if sitting before walking
                self.state.current_posture = "stand"
                self.add_log("command", "INFO", "Auto-standing before movement.")

            self.state.current_posture = "walking"
            self.state.last_command = cmd_clean
            self.state.last_command_timestamp = now

            self.add_log("command", "INFO", f"Simulated locomotion: {cmd_clean.upper()} (duration: {duration_s}s, speed: {speed})")
            return True, f"Simulated {cmd_clean.upper()} executed"

    def trigger_emergency_stop(self) -> str:
        """Immediately halts all simulated movement and engages lock."""
        with self._lock:
            self.state.emergency_stop = True
            self.state.last_command = "stop"
            self.state.current_posture = "stand"
            self.state.last_command_timestamp = time.time()

            # Immediate Auto Mode lock
            self.state.auto_mode_enabled = False
            self.state.auto_mode_state = "BLOCKED"
            self.state.auto_movement_authority = False
            self.state.auto_safety_state = "BLOCKED"
            self.state.auto_current_command = "STOP"

            msg = "EMERGENCY STOP ENGAGED! All simulated locomotion arrested."
            self.add_log("safety", "CRITICAL", msg)
            return msg

    def reset_emergency_stop(self) -> str:
        """Clears emergency stop lock. Does NOT automatically resume Auto Mode."""
        with self._lock:
            self.state.emergency_stop = False
            self.state.last_command = "stop"

            # Auto mode returns to DISABLED / READY; user must explicitly re-enable
            self.state.auto_mode_enabled = False
            self.state.auto_mode_state = "DISABLED"
            self.state.auto_movement_authority = False
            self.state.auto_safety_state = "SAFE"
            self.state.auto_current_command = "STOP"

            msg = "Emergency Stop cleared. System returned to standby."
            self.add_log("safety", "INFO", msg)
            return msg

    def _record_auto_decision_log(self, command: str, reason: str):
        """Records autonomous navigation decisions in the circular log buffer without spamming."""
        now = time.time()
        # Avoid duplicate log entries within 5 seconds unless command or scenario changed
        if (command, self.state.active_scenario) == self._last_logged_auto_decision:
            if now - self._last_logged_auto_time < 5.0:
                return

        self._last_logged_auto_decision = (command, self.state.active_scenario)
        self._last_logged_auto_time = now

        level = "INFO"
        if command in ("STOP", "WAIT"):
            level = "WARNING"

        msg = f"AUTO: {command} | Reason: {reason}"
        self.add_log(
            category="auto",
            level=level,
            message=msg,
            metadata={
                "source": "AUTO",
                "command": command,
                "reason": reason,
                "scenario": self.state.active_scenario,
                "simulated": True,
            },
        )

    def _step_auto_mode(self):
        """
        Executes an autonomous navigation step through the authentic decision engine.
        Pipeline: YOLO/Perception -> NavigationDecisionEngine -> Safety Validation -> Movement Command -> Simulator
        """
        with self._lock:
            # 1. Absolute Priority: Emergency Stop Interlock
            if self.state.emergency_stop:
                self.state.auto_mode_state = "BLOCKED"
                self.state.auto_movement_authority = False
                self.state.auto_safety_state = "BLOCKED"
                self.state.auto_current_command = "STOP"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                return

            # If Auto Mode is not enabled, do not generate automatic motion
            if not self.state.auto_mode_enabled:
                if self.state.auto_mode_state not in ("DISABLED", "READY"):
                    self.state.auto_mode_state = "DISABLED"
                self.state.auto_movement_authority = False
                return

            # 2. IMU Stability & Tilt Safety Check
            roll = abs(self.state.imu_orientation.get("roll", 0.0))
            pitch = abs(self.state.imu_orientation.get("pitch", 0.0))
            if roll > 20.0 or pitch > 20.0:
                self.state.auto_mode_state = "STOPPED"
                self.state.auto_movement_authority = False
                self.state.auto_safety_state = "STOPPED"
                self.state.auto_current_command = "STOP"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self._record_auto_decision_log("STOP", f"Unsafe tilt: roll={roll:.1f}°, pitch={pitch:.1f}° (Safety STOP)")
                return

            # 3. Read Authentic Navigation Decision
            decision = self.state.last_ai_decision
            cmd = decision.get("command", "STOP")
            reason = decision.get("reason", "No decision reason")
            sub_action = decision.get("sub_action")
            now = time.time()

            if cmd == "FORWARD":
                self.state.auto_mode_state = "ACTIVE"
                self.state.auto_movement_authority = True
                self.state.auto_safety_state = "SAFE"
                self.state.auto_current_command = "FORWARD"
                self.state.current_posture = "walking"
                self.state.last_command = "forward"
                self.state.last_command_timestamp = now
                self._record_auto_decision_log("FORWARD", reason)
            elif cmd == "AVOID_OBSTACLE":
                turn_dir = "left" if sub_action == "TURN_LEFT" else "right"
                self.state.auto_mode_state = "ACTIVE"
                self.state.auto_movement_authority = True
                self.state.auto_safety_state = "SAFE"
                self.state.auto_current_command = f"TURN_{turn_dir.upper()}"
                self.state.current_posture = "walking"
                self.state.last_command = turn_dir
                self.state.last_command_timestamp = now
                self._record_auto_decision_log(f"TURN_{turn_dir.upper()}", reason)
            elif cmd in ("TURN_LEFT", "TURN_RIGHT"):
                turn_dir = "left" if cmd == "TURN_LEFT" else "right"
                self.state.auto_mode_state = "ACTIVE"
                self.state.auto_movement_authority = True
                self.state.auto_safety_state = "SAFE"
                self.state.auto_current_command = cmd
                self.state.current_posture = "walking"
                self.state.last_command = turn_dir
                self.state.last_command_timestamp = now
                self._record_auto_decision_log(cmd, reason)
            elif cmd == "STOP":
                self.state.auto_mode_state = "STOPPED"
                self.state.auto_movement_authority = False
                self.state.auto_safety_state = "STOPPED"
                self.state.auto_current_command = "STOP"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self.state.last_command_timestamp = now
                self._record_auto_decision_log("STOP", reason)
            elif cmd == "WAIT":
                self.state.auto_mode_state = "STOPPED"
                self.state.auto_movement_authority = False
                self.state.auto_safety_state = "STOPPED"
                self.state.auto_current_command = "WAIT"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self.state.last_command_timestamp = now
                self._record_auto_decision_log("WAIT", reason)
            else:
                self.state.auto_mode_state = "STOPPED"
                self.state.auto_movement_authority = False
                self.state.auto_safety_state = "STOPPED"
                self.state.auto_current_command = "STOP"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self._record_auto_decision_log("STOP", reason)

    def get_auto_mode(self) -> Dict[str, Any]:
        """Returns current Auto Mode status, state machine, and safety telemetry."""
        with self._lock:
            return {
                "enabled": self.state.auto_mode_enabled,
                "state": self.state.auto_mode_state,
                "ai_detection": self.state.auto_ai_detection,
                "auto_navigation": self.state.auto_navigation,
                "movement_authority": self.state.auto_movement_authority,
                "safety_state": self.state.auto_safety_state,
                "current_command": self.state.auto_current_command,
                "scenario": self.state.active_scenario,
                "mode": self.state.mode,
                "hardware_active": self.state.hardware_active,
                "simulated": True,
                "timestamp": time.time(),
            }

    def enable_auto_mode(self) -> Tuple[bool, str, Dict[str, Any]]:
        """
        Enables autonomous mode only if Emergency Stop is disengaged and system is safe.
        """
        with self._lock:
            if self.state.emergency_stop:
                self.state.auto_mode_state = "BLOCKED"
                self.state.auto_movement_authority = False
                err = "Cannot enable Auto Mode: Emergency Stop is engaged."
                self.add_log("auto", "WARNING", err)
                return False, err, self.get_auto_mode()

            roll = abs(self.state.imu_orientation.get("roll", 0.0))
            pitch = abs(self.state.imu_orientation.get("pitch", 0.0))
            if roll > 20.0 or pitch > 20.0:
                self.state.auto_mode_state = "STOPPED"
                self.state.auto_movement_authority = False
                err = f"Cannot enable Auto Mode: Unsafe tilt detected (roll={roll:.1f}°, pitch={pitch:.1f}°)."
                self.add_log("auto", "WARNING", err)
                return False, err, self.get_auto_mode()

            self.state.auto_mode_enabled = True
            self.state.auto_ai_detection = True
            self.state.auto_navigation = True
            self.state.auto_mode_state = "ACTIVE"
            self.state.auto_safety_state = "SAFE"

            # Execute initial autonomous step immediately
            self._evaluate_navigation_decision()
            self._step_auto_mode()

            self.add_log("auto", "INFO", "Auto Mode ENABLED. Perception and autonomous navigation active.")
            return True, "Auto Mode enabled successfully", self.get_auto_mode()

    def disable_auto_mode(self) -> Tuple[bool, str, Dict[str, Any]]:
        """
        Disables autonomous mode and commands immediate STOP.
        """
        with self._lock:
            self.state.auto_mode_enabled = False
            self.state.auto_mode_state = "DISABLED"
            self.state.auto_ai_detection = False
            self.state.auto_navigation = False
            self.state.auto_movement_authority = False
            self.state.auto_safety_state = "SAFE" if not self.state.emergency_stop else "STOPPED"
            self.state.auto_current_command = "STOP"
            self.state.last_command = "stop"
            self.state.current_posture = "stand"
            self.state.last_command_timestamp = time.time()

            self.add_log("auto", "INFO", "Auto Mode DISABLED. Locomotion halted to STOP.")
            return True, "Auto Mode disabled successfully", self.get_auto_mode()

    def _simulation_loop(self):
        """Continuous background tick updating battery, timeouts, decision, and auto mode."""
        while self._running:
            time.sleep(0.5)
            now = time.time()

            with self._lock:
                # 1. Command Dead-Man Timeout for manual movement
                if not self.state.auto_mode_enabled and self.state.last_command in ("forward", "backward", "left", "right"):
                    dt = now - self.state.last_command_timestamp
                    if dt > self.state.command_timeout_s:
                        self.state.last_command = "stop"
                        self.state.current_posture = "stand"
                        self.add_log("timeout", "INFO", f"Command timeout ({dt:.1f}s > {self.state.command_timeout_s}s): auto-halted to STOP.")

                # 2. Gentle simulated battery drain
                if self.state.current_posture == "walking":
                    self.state.battery_voltage = max(6.4, self.state.battery_voltage - 0.0008)
                else:
                    self.state.battery_voltage = max(6.4, self.state.battery_voltage - 0.0001)

                # Map 6.4V - 8.4V to 0% - 100%
                v_clamped = min(8.4, max(6.4, self.state.battery_voltage))
                self.state.battery_percentage = int(((v_clamped - 6.4) / 2.0) * 100)

            # Re-evaluate navigation decision and step auto mode
            self._evaluate_navigation_decision()
            self._step_auto_mode()

    def get_status(self) -> Dict[str, Any]:
        """Returns comprehensive status dictionary for API."""
        with self._lock:
            return {
                "connected": self.state.connected,
                "mode": self.state.mode,
                "hardware_active": self.state.hardware_active,
                "emergency_stop": self.state.emergency_stop,
                "current_posture": self.state.current_posture,
                "last_command": self.state.last_command,
                "last_command_timestamp": self.state.last_command_timestamp,
                "command_timeout_s": self.state.command_timeout_s,
                "active_scenario": self.state.active_scenario,
                "camera_status": "simulated" if self.state.camera_online else "offline",
                "model_status": "loaded" if self.state.model_loaded else "unavailable",
                "battery": {
                    "voltage": round(self.state.battery_voltage, 2),
                    "percentage": self.state.battery_percentage,
                    "status": self.state.battery_status,
                    "simulated": True,
                },
                "auto_mode": self.get_auto_mode(),
                "simulated": True,
                "label": "SIMULATED / DEMO",
                "timestamp": time.time(),
            }

    def get_telemetry(self) -> Dict[str, Any]:
        """Returns full sensor telemetry dictionary for API."""
        with self._lock:
            return {
                "ultrasonic": {
                    "front": {
                        "distance_cm": self.state.ultrasonic_distances.get("front"),
                        "valid": self.state.ultrasonic_validity.get("front", False),
                        "unit": "cm",
                        "simulated": True,
                    },
                    "left": {
                        "distance_cm": self.state.ultrasonic_distances.get("left"),
                        "valid": self.state.ultrasonic_validity.get("left", False),
                        "unit": "cm",
                        "simulated": True,
                    },
                    "right": {
                        "distance_cm": self.state.ultrasonic_distances.get("right"),
                        "valid": self.state.ultrasonic_validity.get("right", False),
                        "unit": "cm",
                        "simulated": True,
                    },
                    "rear": {
                        "distance_cm": self.state.ultrasonic_distances.get("rear"),
                        "valid": self.state.ultrasonic_validity.get("rear", False),
                        "unit": "cm",
                        "simulated": True,
                    },
                },
                "imu": {
                    "roll": self.state.imu_orientation.get("roll"),
                    "pitch": self.state.imu_orientation.get("pitch"),
                    "heading": self.state.imu_orientation.get("heading"),
                    "is_stable": self.state.imu_stable,
                    "unit": "degrees",
                    "simulated": True,
                },
                "battery": {
                    "voltage": round(self.state.battery_voltage, 2),
                    "percentage": self.state.battery_percentage,
                    "status": self.state.battery_status,
                    "simulated": True,
                },
                "auto_mode": self.get_auto_mode(),
                "simulated": True,
                "label": "SIMULATED / DEMO",
                "timestamp": time.time(),
            }

    def get_navigation(self) -> Dict[str, Any]:
        """Returns AI vision and navigation decision status."""
        with self._lock:
            return {
                "decision": self.state.last_ai_decision,
                "detections": self.state.current_detections,
                "inference_latency_ms": self.state.inference_latency_ms,
                "fps": self.state.simulated_fps,
                "camera_online": self.state.camera_online,
                "model_loaded": self.state.model_loaded,
                "simulated": True,
                "label": "SIMULATED / DEMO",
                "timestamp": time.time(),
            }

    def get_logs(self, limit: int = 50) -> List[Dict[str, Any]]:
        """Returns recent log entries."""
        with self._lock:
            log_slice = list(self.logs)[-limit:]
            return list(reversed(log_slice))
