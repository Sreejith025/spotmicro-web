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


@dataclass
class Position:
    """2D simulation coordinate position."""
    x: float = 0.0
    y: float = 0.0


@dataclass
class Waypoint:
    """Navigation waypoint with sequence number."""
    x: float
    y: float
    sequence: int


@dataclass
class Destination:
    """Simulated goal destination."""
    id: str
    name: str
    position: Position
    description: str = ""


@dataclass
class Route:
    """Planned waypoint route to a destination."""
    destination_id: str
    waypoints: List[Waypoint]
    total_distance: float


# Predefined simulated locations for testing & demonstration
SIMULATED_DESTINATIONS: Dict[str, Destination] = {
    "START_POINT": Destination(
        id="START_POINT",
        name="Start Point",
        position=Position(0.0, 0.0),
        description="Home docking origin (0, 0)",
    ),
    "KITCHEN": Destination(
        id="KITCHEN",
        name="Kitchen",
        position=Position(10.0, 8.0),
        description="Kitchen pantry counter (10, 8)",
    ),
    "LIVING_ROOM": Destination(
        id="LIVING_ROOM",
        name="Living Room",
        position=Position(5.0, 12.0),
        description="Living room seating area (5, 12)",
    ),
    "CHARGING_STATION": Destination(
        id="CHARGING_STATION",
        name="Charging Station",
        position=Position(-5.0, 4.0),
        description="Auxiliary charging station (-5, 4)",
    ),
    "BEDROOM": Destination(
        id="BEDROOM",
        name="Bedroom",
        position=Position(-8.0, 10.0),
        description="Master bedroom entrance (-8, 10)",
    ),
}


# Configured 2D simulation operating boundary (1.5 km circular radius)
MAX_DESTINATION_DISTANCE_METERS = 1500.0

SIMULATION_BOUNDS = {
    "x_min": -1500.0,
    "x_max": 1500.0,
    "y_min": -1500.0,
    "y_max": 1500.0,
    "max_radius": MAX_DESTINATION_DISTANCE_METERS,
}


def plan_simple_route(start: Position, dest: Position, dest_id: str = "CUSTOM") -> Route:
    """
    Computes a deterministic, modular waypoint route between start and arbitrary destination.
    Interpolates evenly spaced intermediate waypoints along the direct vector.
    For short routes (<=20m), uses legacy ~2m spacing (2 to 6 waypoints) to preserve existing behavior and tests.
    For long routes (>20m up to 1.5km), uses sensible spacing of 100m-300m (approx 150m spacing, 4 to 15 waypoints).
    Example: (0, 0) -> (8.4, 6.2) produces waypoints with direct distance 10.4m.
             (0, 0) -> (1500, 0) produces 10 waypoints with spacing 150m.
    """
    x0, y0 = round(start.x, 2), round(start.y, 2)
    xd, yd = round(dest.x, 2), round(dest.y, 2)

    dx = xd - x0
    dy = yd - y0
    direct_dist = math.hypot(dx, dy)

    waypoints: List[Waypoint] = []
    if direct_dist <= 0.5:
        # Already at destination within threshold
        waypoints.append(Waypoint(x=xd, y=yd, sequence=1))
    elif direct_dist <= 20.0:
        # Legacy short-route behavior: ~1 waypoint per 2m, bounded between 2 and 6 waypoints
        num_segments = max(2, min(6, int(math.ceil(direct_dist / 2.0))))
        for i in range(1, num_segments + 1):
            ratio = i / float(num_segments)
            wp_x = round(x0 + dx * ratio, 2)
            wp_y = round(y0 + dy * ratio, 2)
            waypoints.append(Waypoint(x=wp_x, y=wp_y, sequence=i))
    else:
        # Long route strategy: 100m-300m spacing (target ~150m spacing, 4-15 waypoints)
        # e.g., 500m -> 4 waypoints (~125m); 1000m -> 7 waypoints (~143m); 1500m -> 10 waypoints (150m)
        num_segments = max(4, min(15, int(math.ceil(direct_dist / 150.0))))
        for i in range(1, num_segments + 1):
            ratio = i / float(num_segments)
            wp_x = round(x0 + dx * ratio, 2)
            wp_y = round(y0 + dy * ratio, 2)
            waypoints.append(Waypoint(x=wp_x, y=wp_y, sequence=i))

    total_dist = round(direct_dist, 2)

    return Route(
        destination_id=dest_id,
        waypoints=waypoints,
        total_distance=total_dist,
    )


@dataclass
class DestinationAutoState:
    """State machine and telemetry for Destination Auto Mode."""
    enabled: bool = False
    state: str = "IDLE"  # IDLE, DESTINATION_SELECTED, ROUTE_PLANNED, NAVIGATING, OBSTACLE_AVOIDANCE, ARRIVED, STOPPED, BLOCKED
    destination_id: Optional[str] = None
    destination_name: Optional[str] = None
    destination_position: Optional[Position] = None
    current_position: Position = field(default_factory=lambda: Position(0.0, 0.0))
    heading: float = 0.0  # degrees: 0 = +X, 90 = +Y
    route_waypoints: List[Waypoint] = field(default_factory=list)
    total_distance: float = 0.0
    current_waypoint_index: int = 0
    arrival_threshold: float = 0.5
    current_command: str = "STOP"
    safety_state: str = "SAFE"  # SAFE, STOPPED, BLOCKED
    movement_authority: bool = False
    active_scenario: str = "destination_nominal"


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
        # Destination Auto Mode Test Scenarios
        "destination_nominal": {
            "name": "Destination: Nominal Path",
            "description": "Clear corridor to waypoint -> NAVIGATING (FORWARD)",
            "front_dist": 130.0,
            "left_dist": 75.0,
            "right_dist": 80.0,
            "rear_dist": 110.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [],
        },
        "destination_obstacle_front": {
            "name": "Destination: Obstacle Ahead",
            "description": "Front obstacle <30cm while navigating -> OBSTACLE_AVOIDANCE (STOP)",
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
        "destination_obstacle_left": {
            "name": "Destination: Obstacle Left",
            "description": "Obstacle on left flank (<35cm) -> OBSTACLE_AVOIDANCE (TURN_RIGHT)",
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
        "destination_obstacle_right": {
            "name": "Destination: Obstacle Right",
            "description": "Obstacle on right flank (<35cm) -> OBSTACLE_AVOIDANCE (TURN_LEFT)",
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
        "destination_person_center": {
            "name": "Destination: Person in Path",
            "description": "Pedestrian in corridor -> Safety STOP (STOPPED)",
            "front_dist": 120.0,
            "left_dist": 70.0,
            "right_dist": 75.0,
            "rear_dist": 110.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [
                {"class": "person", "confidence": 0.92, "bbox": [0.38, 0.22, 0.62, 0.88]}
            ],
        },
        "destination_stairs_ahead": {
            "name": "Destination: Stairs Ahead",
            "description": "Stairs detected ahead -> Safety STOP (STOPPED)",
            "front_dist": 110.0,
            "left_dist": 70.0,
            "right_dist": 75.0,
            "rear_dist": 110.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [
                {"class": "stairs", "confidence": 0.90, "bbox": [0.32, 0.40, 0.68, 0.85]}
            ],
        },
        "destination_sensor_failure": {
            "name": "Destination: Sensor Failure",
            "description": "Front ultrasonic missing -> Rule 9 safety WAIT/STOP",
            "front_dist": None,
            "left_dist": 70.0,
            "right_dist": 70.0,
            "rear_dist": 90.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [],
        },
        "destination_arrival": {
            "name": "Destination: Arrival Trigger",
            "description": "Simulates immediate arrival at current waypoint/destination -> ARRIVED (STOP)",
            "front_dist": 130.0,
            "left_dist": 75.0,
            "right_dist": 80.0,
            "rear_dist": 110.0,
            "roll": 0.0,
            "pitch": 0.0,
            "detections": [],
        },
    }

    def __init__(self):
        self.state = SimulationState()
        self.dest_state = DestinationAutoState()
        self._lock = threading.RLock()
        self.logs: deque = deque(maxlen=200)

        # Track last logged auto mode decision to avoid spamming circular buffer
        self._last_logged_auto_decision: Tuple[Optional[str], Optional[str]] = (None, None)
        self._last_logged_auto_time: float = 0.0

        # Track last logged destination decision
        self._last_logged_dest_decision: Tuple[Optional[str], Optional[str], Optional[str], Optional[int]] = (None, None, None, None)
        self._last_logged_dest_time: float = 0.0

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
            if scenario_key.startswith("destination_"):
                self.dest_state.active_scenario = scenario_key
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
        self._step_destination_auto()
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

            # 3. Check Auto Mode authority (conflict prevention for both autonomous modes)
            is_free_auto_active = self.state.auto_mode_enabled and self.state.auto_mode_state == "ACTIVE"
            is_dest_auto_active = self.dest_state.enabled and self.dest_state.state in ("NAVIGATING", "OBSTACLE_AVOIDANCE")
            if (is_free_auto_active or is_dest_auto_active) and cmd_clean != "stop":
                mode_label = "Free Auto Mode" if is_free_auto_active else "Destination Auto Mode"
                err = f"{mode_label} is ACTIVE with movement authority. Disable autonomous navigation before sending manual commands."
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
        """Immediately halts all simulated movement and engages lock for all modes."""
        with self._lock:
            self.state.emergency_stop = True
            self.state.last_command = "stop"
            self.state.current_posture = "stand"
            self.state.last_command_timestamp = time.time()

            # Immediate Free Auto Mode lock
            self.state.auto_mode_enabled = False
            self.state.auto_mode_state = "BLOCKED"
            self.state.auto_movement_authority = False
            self.state.auto_safety_state = "BLOCKED"
            self.state.auto_current_command = "STOP"

            # Immediate Destination Auto Mode lock
            self.dest_state.enabled = False
            self.dest_state.state = "BLOCKED"
            self.dest_state.movement_authority = False
            self.dest_state.safety_state = "BLOCKED"
            self.dest_state.current_command = "STOP"

            msg = "EMERGENCY STOP ENGAGED! All simulated locomotion arrested."
            self.add_log("safety", "CRITICAL", msg)
            return msg

    def reset_emergency_stop(self) -> str:
        """Clears emergency stop lock. Does NOT automatically resume any autonomous mode."""
        with self._lock:
            self.state.emergency_stop = False
            self.state.last_command = "stop"

            # Auto mode returns to DISABLED / READY; user must explicitly re-enable
            self.state.auto_mode_enabled = False
            self.state.auto_mode_state = "DISABLED"
            self.state.auto_movement_authority = False
            self.state.auto_safety_state = "SAFE"
            self.state.auto_current_command = "STOP"

            # Destination Auto returns to STOPPED or IDLE; never auto-resumes
            self.dest_state.enabled = False
            self.dest_state.state = "STOPPED" if self.dest_state.destination_id else "IDLE"
            self.dest_state.movement_authority = False
            self.dest_state.safety_state = "SAFE"
            self.dest_state.current_command = "STOP"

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

            # Mode Isolation: Stop Destination Auto if active
            if self.dest_state.enabled or self.dest_state.state in ("NAVIGATING", "OBSTACLE_AVOIDANCE"):
                self.dest_state.enabled = False
                self.dest_state.state = "STOPPED" if self.dest_state.destination_id else "IDLE"
                self.dest_state.movement_authority = False
                self.dest_state.current_command = "STOP"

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
                manual_active = not self.state.auto_mode_enabled and not (self.dest_state.enabled and self.dest_state.state in ("NAVIGATING", "OBSTACLE_AVOIDANCE"))
                if manual_active and self.state.last_command in ("forward", "backward", "left", "right"):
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

            # Re-evaluate navigation decision and step auto modes
            self._evaluate_navigation_decision()
            self._step_auto_mode()
            self._step_destination_auto()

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
                "destination_auto": self.get_destination_auto(),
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

    # -----------------------------------------------------------------------
    # Destination Auto Mode Methods
    # -----------------------------------------------------------------------

    def get_destinations(self) -> List[Dict[str, Any]]:
        """Returns list of all available simulated destinations."""
        with self._lock:
            return [
                {
                    "id": d.id,
                    "name": d.name,
                    "position": {"x": d.position.x, "y": d.position.y},
                    "description": d.description,
                }
                for d in SIMULATED_DESTINATIONS.values()
            ]

    def get_destination_auto(self) -> Dict[str, Any]:
        """Returns current Destination Auto status, position, route, and state machine."""
        with self._lock:
            dist_rem = 0.0
            if self.dest_state.destination_position:
                dist_rem = round(math.hypot(
                    self.dest_state.destination_position.x - self.dest_state.current_position.x,
                    self.dest_state.destination_position.y - self.dest_state.current_position.y,
                ), 2)

            cur_wp = None
            if self.dest_state.route_waypoints and self.dest_state.current_waypoint_index < len(self.dest_state.route_waypoints):
                wp = self.dest_state.route_waypoints[self.dest_state.current_waypoint_index]
                cur_wp = {"x": wp.x, "y": wp.y, "sequence": wp.sequence}

            tot_dist = self.dest_state.total_distance
            prog = 0.0
            if self.dest_state.state == "ARRIVED":
                prog = 100.0
            elif tot_dist > 0.0:
                prog = max(0.0, min(100.0, round((1.0 - (dist_rem / tot_dist)) * 100.0, 1)))

            dest_dict = None
            if self.dest_state.destination_id and self.dest_state.destination_position:
                dest_dict = {
                    "id": self.dest_state.destination_id,
                    "name": self.dest_state.destination_name,
                    "position": {
                        "x": self.dest_state.destination_position.x,
                        "y": self.dest_state.destination_position.y,
                    },
                }

            route_dict = None
            if self.dest_state.route_waypoints:
                route_dict = {
                    "destination_id": self.dest_state.destination_id,
                    "waypoints": [
                        {"x": w.x, "y": w.y, "sequence": w.sequence}
                        for w in self.dest_state.route_waypoints
                    ],
                    "total_distance": self.dest_state.total_distance,
                }

            return {
                "enabled": self.dest_state.enabled,
                "state": self.dest_state.state,
                "destination": dest_dict,
                "current_position": {
                    "x": round(self.dest_state.current_position.x, 2),
                    "y": round(self.dest_state.current_position.y, 2),
                },
                "heading": round(self.dest_state.heading, 1),
                "route": route_dict,
                "current_waypoint": cur_wp,
                "current_waypoint_index": self.dest_state.current_waypoint_index,
                "total_waypoints": len(self.dest_state.route_waypoints),
                "distance_remaining": dist_rem,
                "route_progress": prog,
                "arrival_threshold": self.dest_state.arrival_threshold,
                "current_command": self.dest_state.current_command,
                "safety_state": self.dest_state.safety_state,
                "movement_authority": self.dest_state.movement_authority,
                "mode": self.state.mode,
                "hardware_active": self.state.hardware_active,
                "simulated": True,
                "max_destination_distance": MAX_DESTINATION_DISTANCE_METERS,
                "simulation_radius": MAX_DESTINATION_DISTANCE_METERS,
                "active_scenario": self.dest_state.active_scenario,
                "timestamp": time.time(),
            }

    def enable_destination_auto(self) -> Tuple[bool, str, Dict[str, Any]]:
        """Enables Destination Auto mode and stops Free Auto mode if active."""
        with self._lock:
            if self.state.emergency_stop:
                self.dest_state.state = "BLOCKED"
                self.dest_state.movement_authority = False
                err = "Cannot enable Destination Auto Mode: Emergency Stop is engaged."
                self.add_log("destination", "WARNING", err)
                return False, err, self.get_destination_auto()

            # Mode Isolation: Stop Free Auto if enabled
            if self.state.auto_mode_enabled:
                self.disable_auto_mode()

            self.dest_state.enabled = True
            if self.dest_state.state in ("BLOCKED", "STOPPED"):
                self.dest_state.state = "IDLE" if not self.dest_state.destination_id else "ROUTE_PLANNED"

            msg = "Destination Auto Mode enabled (Standby)."
            self.add_log("destination", "INFO", msg)
            return True, msg, self.get_destination_auto()

    def disable_destination_auto(self) -> Tuple[bool, str, Dict[str, Any]]:
        """Disables Destination Auto mode and halts locomotion."""
        with self._lock:
            self.dest_state.enabled = False
            self.dest_state.state = "IDLE"
            self.dest_state.movement_authority = False
            self.dest_state.current_command = "STOP"
            self.dest_state.safety_state = "SAFE" if not self.state.emergency_stop else "STOPPED"
            self.state.last_command = "stop"
            self.state.current_posture = "stand"
            self.state.last_command_timestamp = time.time()

            msg = "Destination Auto Mode disabled."
            self.add_log("destination", "INFO", msg)
            return True, msg, self.get_destination_auto()

    def set_destination_coordinates(
        self,
        x: Any,
        y: Any,
        name: Optional[str] = None,
        plan_route: bool = False,
        dest_id: Optional[str] = None,
    ) -> Tuple[bool, str, Dict[str, Any]]:
        """
        Sets arbitrary valid X/Y destination coordinates within simulation bounds.
        Validates finite numbers within 1.5 km circular operating radius (sqrt(x^2 + y^2) <= 1500.0).
        Clears previous route and sets state to DESTINATION_SELECTED (or ROUTE_PLANNED if plan_route=True).
        """
        with self._lock:
            # Type and numeric validation
            if isinstance(x, bool) or isinstance(y, bool):
                err = f"Invalid destination coordinates ({x}, {y}): values must be numeric, not boolean."
                self.add_log("destination", "WARNING", err)
                return False, err, self.get_destination_auto()

            try:
                xf = float(x)
                yf = float(y)
            except (ValueError, TypeError):
                err = f"Invalid destination coordinates ({x}, {y}): values must be numeric."
                self.add_log("destination", "WARNING", err)
                return False, err, self.get_destination_auto()

            # Finite check (reject NaN, Inf)
            if not math.isfinite(xf) or not math.isfinite(yf):
                err = f"Invalid destination coordinates ({x}, {y}): coordinates must be finite (not NaN or Inf)."
                self.add_log("destination", "WARNING", err)
                return False, err, self.get_destination_auto()

            # Radial circular distance validation (Section 1: sqrt(x^2 + y^2) <= 1500.0m)
            radial_dist = math.hypot(xf, yf)
            if radial_dist > MAX_DESTINATION_DISTANCE_METERS:
                err = f"Destination is outside the 1.5 km simulation radius ({radial_dist:.1f}m > {MAX_DESTINATION_DISTANCE_METERS:.0f}m)."
                self.add_log("destination", "WARNING", err)
                return False, err, self.get_destination_auto()

            # If robot is navigating, stop active locomotion before replacing destination
            if self.dest_state.state in ("NAVIGATING", "OBSTACLE_AVOIDANCE"):
                self.dest_state.current_command = "STOP"
                self.dest_state.movement_authority = False
                self.state.last_command = "stop"
                self.state.current_posture = "stand"

            dest_pos = Position(round(xf, 2), round(yf, 2))
            dest_name = name or f"Target ({xf:.1f}, {yf:.1f})"

            target_id = dest_id or "CUSTOM"
            self.dest_state.destination_id = target_id
            self.dest_state.destination_name = dest_name
            self.dest_state.destination_position = dest_pos
            self.dest_state.current_waypoint_index = 0

            # If robot is already at target, reset to origin to allow re-navigation if target != origin
            if math.hypot(dest_pos.x - self.dest_state.current_position.x, dest_pos.y - self.dest_state.current_position.y) <= self.dest_state.arrival_threshold:
                if dest_pos.x != 0.0 or dest_pos.y != 0.0:
                    self.dest_state.current_position = Position(0.0, 0.0)

            if plan_route:
                route = plan_simple_route(self.dest_state.current_position, dest_pos, target_id)
                self.dest_state.route_waypoints = route.waypoints
                self.dest_state.total_distance = route.total_distance
                self.dest_state.state = "ROUTE_PLANNED"
                msg = f"Selected destination {dest_name} and planned route ({len(route.waypoints)} waypoints, {route.total_distance}m)."
            else:
                self.dest_state.route_waypoints = []
                self.dest_state.total_distance = 0.0
                self.dest_state.state = "DESTINATION_SELECTED"
                msg = f"Selected destination {dest_name}. Plan route to proceed."

            self.add_log("destination", "INFO", msg)
            return True, msg, self.get_destination_auto()

    def select_destination(self, destination_id: str, plan_route: bool = True) -> Tuple[bool, str, Dict[str, Any]]:
        """Selects a destination from simulated destinations list or legacy ID."""
        with self._lock:
            if destination_id in SIMULATED_DESTINATIONS:
                dest = SIMULATED_DESTINATIONS[destination_id]
                return self.set_destination_coordinates(
                    dest.position.x, dest.position.y, name=dest.name, plan_route=plan_route, dest_id=dest.id
                )
            err = f"Unknown destination '{destination_id}'."
            return False, err, self.get_destination_auto()

    def clear_destination(self) -> Tuple[bool, str, Dict[str, Any]]:
        """
        Clears destination, route, and waypoints; halts locomotion; resets to IDLE.
        """
        with self._lock:
            if self.dest_state.state in ("NAVIGATING", "OBSTACLE_AVOIDANCE"):
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self.state.last_command_timestamp = time.time()

            self.dest_state.enabled = False
            self.dest_state.destination_id = None
            self.dest_state.destination_name = None
            self.dest_state.destination_position = None
            self.dest_state.route_waypoints = []
            self.dest_state.total_distance = 0.0
            self.dest_state.current_waypoint_index = 0
            self.dest_state.current_command = "STOP"
            self.dest_state.movement_authority = False
            self.dest_state.safety_state = "SAFE" if not self.state.emergency_stop else "BLOCKED"
            self.dest_state.state = "BLOCKED" if self.state.emergency_stop else "IDLE"

            msg = "Destination cleared. Reset to IDLE."
            self.add_log("destination", "INFO", msg)
            return True, msg, self.get_destination_auto()

    def plan_route_for_current(self) -> Tuple[bool, str, Dict[str, Any]]:
        """Computes / recomputes route to currently selected destination."""
        with self._lock:
            if not self.dest_state.destination_position:
                return False, "No destination selected to plan route for.", self.get_destination_auto()

            route = plan_simple_route(
                self.dest_state.current_position,
                self.dest_state.destination_position,
                self.dest_state.destination_id or "CUSTOM",
            )
            self.dest_state.route_waypoints = route.waypoints
            self.dest_state.total_distance = route.total_distance
            self.dest_state.current_waypoint_index = 0
            self.dest_state.state = "ROUTE_PLANNED"

            msg = f"Route planned to '{self.dest_state.destination_name}' ({len(route.waypoints)} waypoints, {route.total_distance}m)."
            self.add_log("destination", "INFO", msg)
            return True, msg, self.get_destination_auto()

    def start_destination_navigation(self) -> Tuple[bool, str, Dict[str, Any]]:
        """Starts active navigation towards destination waypoints."""
        with self._lock:
            if self.state.emergency_stop:
                self.dest_state.state = "BLOCKED"
                self.dest_state.movement_authority = False
                return False, "Cannot start navigation: Emergency Stop is engaged.", self.get_destination_auto()

            if not self.dest_state.destination_id or not self.dest_state.route_waypoints:
                return False, "Cannot start navigation: Please select a destination and plan a route first.", self.get_destination_auto()

            roll = abs(self.state.imu_orientation.get("roll", 0.0))
            pitch = abs(self.state.imu_orientation.get("pitch", 0.0))
            if roll > 20.0 or pitch > 20.0:
                self.dest_state.state = "STOPPED"
                self.dest_state.movement_authority = False
                return False, f"Cannot start navigation: Unsafe tilt detected ({roll:.1f}°, {pitch:.1f}°).", self.get_destination_auto()

            # Mode Isolation: Stop Free Auto if enabled
            if self.state.auto_mode_enabled:
                self.disable_auto_mode()

            self.dest_state.enabled = True
            self.dest_state.state = "NAVIGATING"
            self.dest_state.movement_authority = True
            self.dest_state.safety_state = "SAFE"

            # Execute first navigation step immediately
            self._evaluate_navigation_decision()
            self._step_destination_auto()

            msg = f"Started Destination Navigation toward '{self.dest_state.destination_name}'."
            self.add_log("destination", "INFO", msg)
            return True, msg, self.get_destination_auto()

    def stop_destination_navigation(self) -> Tuple[bool, str, Dict[str, Any]]:
        """Stops active destination navigation."""
        with self._lock:
            self.dest_state.state = "STOPPED"
            self.dest_state.movement_authority = False
            self.dest_state.current_command = "STOP"
            self.state.last_command = "stop"
            self.state.current_posture = "stand"
            self.state.last_command_timestamp = time.time()

            msg = "Destination Navigation stopped."
            self.add_log("destination", "INFO", msg)
            return True, msg, self.get_destination_auto()

    def set_destination_scenario(self, scenario_key: str) -> Tuple[bool, str, Dict[str, Any]]:
        """Applies scenario specifically for Destination Auto."""
        with self._lock:
            self.dest_state.active_scenario = scenario_key
            success = self.apply_scenario(scenario_key)
            if not success:
                return False, f"Unknown scenario '{scenario_key}'", self.get_destination_auto()

            self._step_destination_auto()
            return True, f"Applied scenario '{scenario_key}' for Destination Auto", self.get_destination_auto()

    def _step_destination_auto(self):
        """
        Executes a waypoint navigation decision cycle.
        Applies existing safety hierarchy:
        1. Emergency Stop
        2. Unsafe IMU / tilt
        3. Person safety stop
        4. Stairs safety stop
        5. Invalid / stale sensor data (Rule 9)
        6. Obstacle avoidance
        7. Destination navigation
        8. Normal movement
        """
        with self._lock:
            # 1. Emergency Stop Interlock
            if self.state.emergency_stop:
                self.dest_state.state = "BLOCKED"
                self.dest_state.movement_authority = False
                self.dest_state.safety_state = "BLOCKED"
                self.dest_state.current_command = "STOP"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                return

            if not self.dest_state.enabled or self.dest_state.state not in ("NAVIGATING", "OBSTACLE_AVOIDANCE"):
                return

            now = time.time()

            # 2. IMU Stability & Tilt Safety Check
            roll = abs(self.state.imu_orientation.get("roll", 0.0))
            pitch = abs(self.state.imu_orientation.get("pitch", 0.0))
            if roll > 20.0 or pitch > 20.0:
                self.dest_state.state = "STOPPED"
                self.dest_state.movement_authority = False
                self.dest_state.safety_state = "STOPPED"
                self.dest_state.current_command = "STOP"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self._record_destination_decision_log("STOP", f"Unsafe tilt: roll={roll:.1f}°, pitch={pitch:.1f}°")
                return

            # Check special destination_arrival scenario
            if self.dest_state.active_scenario == "destination_arrival" and self.dest_state.destination_position:
                self.dest_state.current_position.x = self.dest_state.destination_position.x
                self.dest_state.current_position.y = self.dest_state.destination_position.y
                self.dest_state.current_waypoint_index = max(0, len(self.dest_state.route_waypoints) - 1)
                self.dest_state.state = "ARRIVED"
                self.dest_state.current_command = "STOP"
                self.dest_state.movement_authority = False
                self.dest_state.safety_state = "SAFE"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self._record_destination_decision_log("STOP", "Destination arrival reached via simulation scenario.")
                return

            # 3. Authentic Navigation Decision from NavigationDecisionEngine
            decision = self.state.last_ai_decision
            cmd = decision.get("command", "STOP")
            reason = decision.get("reason", "Safety evaluation")
            sub_action = decision.get("sub_action")

            # Check Safety Stops (Person, Stairs, Front obstacle <30cm, Sensor failure)
            if cmd == "STOP":
                if "obstacle" in reason.lower() or "distance" in reason.lower():
                    self.dest_state.state = "OBSTACLE_AVOIDANCE"
                else:
                    self.dest_state.state = "STOPPED"
                self.dest_state.movement_authority = False
                self.dest_state.safety_state = "STOPPED"
                self.dest_state.current_command = "STOP"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self._record_destination_decision_log("STOP", reason)
                return

            if cmd == "WAIT":
                self.dest_state.state = "STOPPED"
                self.dest_state.movement_authority = False
                self.dest_state.safety_state = "STOPPED"
                self.dest_state.current_command = "WAIT"
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self._record_destination_decision_log("WAIT", reason)
                return

            if cmd == "AVOID_OBSTACLE" or cmd in ("TURN_LEFT", "TURN_RIGHT"):
                self.dest_state.state = "OBSTACLE_AVOIDANCE"
                self.dest_state.movement_authority = True
                self.dest_state.safety_state = "SAFE"
                turn_dir = "TURN_LEFT" if (sub_action == "TURN_LEFT" or cmd == "TURN_LEFT") else "TURN_RIGHT"
                self.dest_state.current_command = turn_dir
                self.state.last_command = "left" if turn_dir == "TURN_LEFT" else "right"
                self.state.current_posture = "walking"
                self._record_destination_decision_log(turn_dir, f"Obstacle avoidance active: {reason}")
                return

            # 4. Corridor is clear! Perform Waypoint Navigation
            if not self.dest_state.route_waypoints:
                self.dest_state.state = "STOPPED"
                self.dest_state.current_command = "STOP"
                self.dest_state.movement_authority = False
                return

            # Check if destination reached
            dest_pos = self.dest_state.destination_position
            if dest_pos:
                dist_to_dest = math.hypot(dest_pos.x - self.dest_state.current_position.x, dest_pos.y - self.dest_state.current_position.y)
                if dist_to_dest <= self.dest_state.arrival_threshold:
                    self.dest_state.state = "ARRIVED"
                    self.dest_state.current_command = "STOP"
                    self.dest_state.movement_authority = False
                    self.dest_state.safety_state = "SAFE"
                    self.state.last_command = "stop"
                    self.state.current_posture = "stand"
                    self._record_destination_decision_log("STOP", f"DESTINATION REACHED! Arrived at {self.dest_state.destination_name} (dist={dist_to_dest:.2f}m).")
                    return

            # Get current waypoint
            idx = self.dest_state.current_waypoint_index
            if idx >= len(self.dest_state.route_waypoints):
                self.dest_state.state = "ARRIVED"
                self.dest_state.current_command = "STOP"
                self.dest_state.movement_authority = False
                self.state.last_command = "stop"
                self.state.current_posture = "stand"
                self._record_destination_decision_log("STOP", "All waypoints reached. Navigation complete.")
                return

            target_wp = self.dest_state.route_waypoints[idx]
            d_wp = math.hypot(target_wp.x - self.dest_state.current_position.x, target_wp.y - self.dest_state.current_position.y)

            if d_wp <= self.dest_state.arrival_threshold:
                self.dest_state.current_waypoint_index += 1
                if self.dest_state.current_waypoint_index >= len(self.dest_state.route_waypoints):
                    self.dest_state.state = "ARRIVED"
                    self.dest_state.current_command = "STOP"
                    self.dest_state.movement_authority = False
                    self.state.last_command = "stop"
                    self.state.current_posture = "stand"
                    self._record_destination_decision_log("STOP", f"DESTINATION REACHED! Arrived at {self.dest_state.destination_name}.")
                    return
                target_wp = self.dest_state.route_waypoints[self.dest_state.current_waypoint_index]
                d_wp = math.hypot(target_wp.x - self.dest_state.current_position.x, target_wp.y - self.dest_state.current_position.y)

            # Move toward target waypoint
            self.dest_state.state = "NAVIGATING"
            self.dest_state.movement_authority = True
            self.dest_state.safety_state = "SAFE"

            dx = target_wp.x - self.dest_state.current_position.x
            dy = target_wp.y - self.dest_state.current_position.y
            target_angle = math.degrees(math.atan2(dy, dx))
            angle_diff = (target_angle - self.dest_state.heading + 180) % 360 - 180

            if abs(angle_diff) > 25.0:
                if angle_diff > 0:
                    self.dest_state.current_command = "TURN_LEFT"
                    self.dest_state.heading = round((self.dest_state.heading + 15.0) % 360, 1)
                    self.state.last_command = "left"
                else:
                    self.dest_state.current_command = "TURN_RIGHT"
                    self.dest_state.heading = round((self.dest_state.heading - 15.0) % 360, 1)
                    self.state.last_command = "right"
                self.state.current_posture = "walking"
                self.state.last_command_timestamp = now
                self._record_destination_decision_log(self.dest_state.current_command, f"Aligning heading toward waypoint {idx+1} ({target_wp.x}, {target_wp.y})")
            else:
                step = min(0.5, d_wp)
                rad = math.radians(target_angle)
                self.dest_state.current_position.x = round(self.dest_state.current_position.x + math.cos(rad) * step, 2)
                self.dest_state.current_position.y = round(self.dest_state.current_position.y + math.sin(rad) * step, 2)
                self.dest_state.current_command = "FORWARD"
                self.state.last_command = "forward"
                self.state.current_posture = "walking"
                self.state.last_command_timestamp = now
                self._record_destination_decision_log("FORWARD", f"Advancing toward waypoint {idx+1} ({target_wp.x}, {target_wp.y}) - remaining: {d_wp:.2f}m")

    def _record_destination_decision_log(self, command: str, reason: str):
        """Records Destination Auto decisions into circular buffer."""
        now = time.time()
        key = (command, self.dest_state.state, self.dest_state.active_scenario, self.dest_state.current_waypoint_index)
        if key == self._last_logged_dest_decision and now - self._last_logged_dest_time < 3.0:
            return

        self._last_logged_dest_decision = key
        self._last_logged_dest_time = now

        level = "INFO"
        if command in ("STOP", "WAIT") or self.dest_state.state in ("STOPPED", "BLOCKED"):
            level = "WARNING"

        dist_rem = 0.0
        if self.dest_state.destination_position:
            dist_rem = round(math.hypot(
                self.dest_state.destination_position.x - self.dest_state.current_position.x,
                self.dest_state.destination_position.y - self.dest_state.current_position.y,
            ), 2)

        cur_wp = None
        if self.dest_state.route_waypoints and self.dest_state.current_waypoint_index < len(self.dest_state.route_waypoints):
            wp = self.dest_state.route_waypoints[self.dest_state.current_waypoint_index]
            cur_wp = {"x": wp.x, "y": wp.y, "sequence": wp.sequence}

        msg = f"DESTINATION: {command} | State: {self.dest_state.state} | Reason: {reason}"
        self.add_log(
            category="destination",
            level=level,
            message=msg,
            metadata={
                "source": "DESTINATION",
                "mode": "DESTINATION_AUTO",
                "destination": self.dest_state.destination_name or self.dest_state.destination_id or "NONE",
                "current_position": {
                    "x": self.dest_state.current_position.x,
                    "y": self.dest_state.current_position.y,
                },
                "current_waypoint": cur_wp,
                "command": command,
                "reason": reason,
                "distance_remaining": dist_rem,
                "simulated": True,
            },
        )
