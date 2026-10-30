# SpotMicro Robot Control Dashboard (Stage 3)

Professional, responsive web dashboard and simulation backend for the **SpotMicro quadruped robot**.

> [!IMPORTANT]
> **SAFETY NOTICE: SIMULATION DASHBOARD ONLY**
> This stage operates in **pure software simulation mode**. No physical servos, PCA9685 PWM drivers, GPIO pins, or motor controllers are activated. All sensor values and camera streams are explicitly labeled **SIMULATED / DEMO**.

---

## 1. Project Structure

```text
d:\spotmicro\
├── web/
│   ├── README.md                      # This documentation file
│   ├── backend/                       # Python Flask REST API & WebSocket server
│   │   ├── __init__.py
│   │   ├── app.py                     # Flask-SocketIO entry point & API endpoints
│   │   └── simulation.py              # Deterministic quadruped telemetry simulator
│   └── frontend/                      # React + TypeScript + Vite + Tailwind CSS
│       ├── package.json
│       ├── vite.config.ts             # Dev proxy for /api and /socket.io
│       ├── tailwind.config.js         # Industrial dark robotics theme
│       ├── tsconfig.json
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── App.tsx                # Main container & WebSocket coordinator
│           ├── index.css
│           ├── types/index.ts         # TypeScript interfaces
│           ├── services/
│           │   ├── api.ts             # REST client
│           │   └── socket.ts          # Socket.IO client
│           ├── components/
│           │   ├── common/            # Badge, Card, SimulatedBanner
│           │   └── layout/            # TopBar, Sidebar
│           └── pages/
│               ├── OverviewPage.tsx        # High-level metrics, sonar map, attitude
│               ├── ManualControlPage.tsx   # D-Pad, keyboard controls, E-Stop
│               ├── AIVisionPage.tsx        # YOLO11n preview & perception HUD
│               ├── SensorsTelemetryPage.tsx# Sonar array & BNO055 IMU health
│               ├── NavigationLogsPage.tsx  # Circular event log viewer
│               └── SettingsPage.tsx        # Scenario injector & safety thresholds
```

---

## 2. Installation & Prerequisites

### 2.1 Backend Prerequisites
Python 3.10+ with Flask, Flask-CORS, and Flask-SocketIO:
```bash
pip install flask flask-cors flask-socketio simple-websocket
```

### 2.2 Frontend Prerequisites
Node.js 18+ and npm:
```bash
cd web/frontend
npm install
```

---

## 3. How to Start the Dashboard

### Step 1: Start the Backend Server (Terminal 1)
From project root (`D:\spotmicro`):
```bash
python -m web.backend.server
```
Or from `D:\spotmicro\web\backend`:
```bash
python server.py
```
*Output: Starts Flask-SocketIO server on `http://127.0.0.1:5000` (Simulation Mode).*

### Step 2: Start the Frontend Dev Server (Terminal 2)
From `D:\spotmicro\web\frontend`:
```bash
npm run dev
```
*Output: Vite dev server ready on `http://localhost:5173`.*

### Step 3: Access the Dashboard Locally
Open your browser at:
```text
http://localhost:5173
```
The Vite development proxy automatically forwards `/api/*` and `/socket.io/*` requests to the Python Flask backend at port `5000`.

---

## 4. REST API Endpoint Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health check confirming simulation backend is operational. |
| `GET` | `/api/status` | High-level robot status, connection state, posture, and battery. |
| `GET` | `/api/telemetry` | 4 ultrasonic sonar readings, BNO055 IMU angles, and validity flags. |
| `GET` | `/api/navigation` | Current AI decision, confidence scores, detections, and FPS. |
| `POST` | `/api/commands` | Submits locomotion commands (`forward`, `backward`, `left`, `right`, `stop`, `stand`, `sit`). |
| `POST` | `/api/emergency-stop` | Engages emergency stop lock; halts all simulated motion immediately. |
| `POST` | `/api/reset-emergency-stop` | Clears the emergency stop lock. |
| `POST` | `/api/simulation/scenario`| Selects deterministic mock scenario (`nominal`, `person_ahead`, `obstacle_center`, `tilt_hazard`, `sensor_fault`, `both_blocked`). |
| `GET` | `/api/config` | System parameters, allowed commands, and safety rule definitions. |
| `GET` | `/api/logs` | Returns recent time-stamped events from the circular log buffer. |

### WebSocket Real-Time Events

- `telemetry_update`: Broadcasts sensor data (ultrasonic, IMU, battery) at 1 Hz.
- `status_update`: Broadcasts posture, current command, and E-Stop state.
- `navigation_update`: Broadcasts latest YOLO11n decisions and detected hazards.
- `command_executed`: Emitted whenever a user command is acknowledged.
- `emergency_stop_triggered`: High-priority broadcast when E-Stop is engaged.

---

## 5. Dashboard Panels & Features

1. **Overview**:
   - Connection status indicator (`ONLINE` / `OFFLINE`).
   - Quadruped posture state (`STAND`, `SIT`, `WALKING`, `STOPPED`).
   - HC-SR04 sonar proximity radar widget (Front, Left, Right, Rear).
   - BNO055 artificial horizon attitude indicator with $\pm 20^\circ$ safe tilt zone.
   - Quick battery level gauge and AI perception decision banner.
2. **Manual Control**:
   - Industrial D-Pad (Forward, Backward, Turn Left, Turn Right, Stop, Stand, Sit).
   - **Keyboard Navigation (Release-to-Stop)**: Hold <kbd>W</kbd>/<kbd>↑</kbd>, <kbd>A</kbd>/<kbd>←</kbd>, <kbd>S</kbd>/<kbd>↓</kbd>, <kbd>D</kbd>/<kbd>→</kbd>. Releasing any key immediately commands `STOP`.
   - Giant high-visibility **Emergency Stop** button (<kbd>Esc</kbd> shortcut).
   - Virtual speed and command duration sliders.
   - Hardware mode lock with safety modal explanation.
3. **AI Vision**:
   - Synthetic camera preview area with central navigation corridor guide lines ($x \in [0.25, 0.75]$).
   - Color-coded bounding box annotations with confidence percentages.
   - Live FPS and inference latency indicators.
   - Stream toggle simulation (Stream Active vs. Disconnected).
   - Known YOLO11n model domain constraints card (chair recall, stair safety stop, door traversability rule).
4. **Sensors & Telemetry**:
   - Four ultrasonic distance bars with Stop ($<30\text{ cm}$) and Caution ($<65\text{ cm}$) zones.
   - BNO055 IMU Roll, Pitch, and Heading meters with tip-over prevention warning.
   - Sensor freshness and Rule 9 integrity indicator.
5. **Navigation Logs**:
   - Searchable, category-filtered event log table.
   - JSON export capability.
   - Severity badges (`CRITICAL`, `ERROR`, `WARNING`, `INFO`).
6. **Settings**:
   - **Interactive Scenario Injector**: Test real-time reactions to Person in Path, Severe Tilt, Center Obstacle, or Sonar Disconnect.
   - Engine safety thresholds display.
   - Raspberry Pi 5 hardware deployment checklist.

---

## 6. Safety & Security Policies

- **Emergency Stop Priority**: When E-Stop is active, all movement commands are rejected with HTTP 400.
- **Rule 9 Enforcement**: Missing or stale sensor readings never imply that the path is clear (`WAIT` state).
- **Tilt Interlock**: Movement commands are rejected if simulated roll or pitch exceeds $\pm 20.0^\circ$.
- **Dead-Man Timeout**: Commands auto-halt to `STOP` after `command_timeout_s` ($2.0\text{ s}$).
- **Localhost Binding**: Flask server binds to `127.0.0.1` and CORS is restricted to local development origins.

---

## 7. Verification & Tests

### Run Backend Unit Tests:
```bash
python -m unittest tests.test_web_backend -v
```

### Run All Project Tests (Stages 1, 2A, 3):
```bash
python -m unittest tests.test_navigation tests.test_camera_pipeline tests.test_web_backend -v
```
*(All 61 tests run in software-only mode in ~0.3 seconds).*

### Test Frontend Production Build:
```bash
cd web/frontend
npm run build
```
*(Builds static production bundle into `web/frontend/dist/` without errors).*

---

## 8. Future Raspberry Pi 5 Hardware Integration (Stage 4)

When transitioning from local simulation to the physical robot:
1. **Network Binding**: Run backend on Raspberry Pi 5 binding to local WiFi IP (`0.0.0.0:5000`).
2. **Hardware Adapter Layer**: Implement an explicit hardware adapter that routes validated commands to `app/gait_controller.py` only after explicit physical confirmation.
3. **Elevated Stand Verification**: Conduct tethered bench tests with legs elevated before free-floor operation.
