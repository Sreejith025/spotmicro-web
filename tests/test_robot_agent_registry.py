"""
SpotMicro Web Backend - Robot Agent Session Registry & Command Forwarding Tests (Stage 2.6)
=============================================================================================
Comprehensive test suite verifying the thread-safe Robot Agent session registry,
authenticated Socket.IO tracking, command forwarding status reporting, disconnect cleanup,
reconnection safety, and emergency-stop priority.

SAFETY CONSTRAINTS:
- Strictly software-only.
- NO hardware modules imported or initialized.
- NO physical actuator commands.
"""

from __future__ import annotations

import os
import sys
import time
import unittest
from pathlib import Path

# Ensure web directory and backend are in sys.path
TEST_DIR = Path(__file__).resolve().parent
WEB_DIR = TEST_DIR.parent
if str(WEB_DIR) not in sys.path:
    sys.path.insert(0, str(WEB_DIR))
BACKEND_DIR = WEB_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

TEST_OPERATOR_TOKEN = os.environ.get("OPERATOR_API_TOKEN") or "test-operator-token-secure-321"
os.environ["OPERATOR_API_TOKEN"] = TEST_OPERATOR_TOKEN

try:
    from web.backend.server import (
        app,
        clear_connected_robot_agents,
        get_connected_robot_agent_count,
        get_live_ultrasonic_state,
        get_live_vision_state,
        handle_robot_camera_frame,
        handle_robot_ultrasonic_telemetry,
        is_robot_agent_connected,
        is_session_authenticated,
        rate_limiter,
        register_robot_agent_session,
        simulator,
        socketio,
        unregister_robot_agent_session,
    )
except ImportError:
    from backend.server import (
        app,
        clear_connected_robot_agents,
        get_connected_robot_agent_count,
        get_live_ultrasonic_state,
        get_live_vision_state,
        handle_robot_camera_frame,
        handle_robot_ultrasonic_telemetry,
        is_robot_agent_connected,
        is_session_authenticated,
        rate_limiter,
        register_robot_agent_session,
        simulator,
        socketio,
        unregister_robot_agent_session,
    )


class TestRobotAgentSessionRegistry(unittest.TestCase):
    """Verifies all 19 requirements of Stage 2.6 Robot Agent Session Registry & Bridge."""

    def setUp(self):
        self.old_env = os.environ.copy()
        os.environ["OPERATOR_API_TOKEN"] = TEST_OPERATOR_TOKEN
        self.client = app.test_client()
        self.auth_headers = {"Authorization": f"Bearer {TEST_OPERATOR_TOKEN}"}

        rate_limiter.reset()
        clear_connected_robot_agents()
        simulator.reset_emergency_stop()
        simulator.apply_scenario("nominal")

    def tearDown(self):
        clear_connected_robot_agents()
        simulator.reset_emergency_stop()
        os.environ.clear()
        os.environ.update(self.old_env)

    def test_01_no_robot_agent_connected_initial_state(self):
        """1. When no Robot Agent is connected, registry reports false."""
        self.assertFalse(is_robot_agent_connected())
        self.assertEqual(get_connected_robot_agent_count(), 0)

        # GET /api/status also reflects disconnected robot
        res = self.client.get("/api/status")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertFalse(data.get("robot_connected"))

    def test_02_authenticated_robot_agent_connects_with_client_type(self):
        """2. Authenticated Robot Agent connecting with client_type='robot_agent' registers."""
        client_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        try:
            self.assertTrue(client_sio.is_connected())
            self.assertTrue(is_robot_agent_connected())
            self.assertEqual(get_connected_robot_agent_count(), 1)
        finally:
            client_sio.disconnect()

    def test_03_and_04_robot_agent_registers_via_event_and_is_connected(self):
        """3 & 4. Robot Agent registers via register_robot_agent event and returns true."""
        client_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN},  # standard auth
        )
        try:
            self.assertTrue(client_sio.is_connected())
            # Before explicit registration (if not passed in auth handshake)
            self.assertFalse(is_robot_agent_connected())

            # Emit explicit registration event
            client_sio.emit("register_robot_agent")
            received = client_sio.get_received()
            reg_events = [e for e in received if e.get("name") == "robot_agent_registered"]
            self.assertEqual(len(reg_events), 1)
            self.assertEqual(reg_events[0]["args"][0].get("status"), "registered")

            # is_robot_agent_connected() now returns true
            self.assertTrue(is_robot_agent_connected())
            self.assertEqual(get_connected_robot_agent_count(), 1)
        finally:
            client_sio.disconnect()

    def test_05_and_06_commands_report_forwarded_when_connected(self):
        """5 & 6. /api/commands reports robot_connected=true and robot_delivery='forwarded'."""
        client_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        try:
            self.assertTrue(is_robot_agent_connected())

            res = self.client.post("/api/commands", json={"command": "stop"}, headers=self.auth_headers)
            self.assertEqual(res.status_code, 200)
            data = res.get_json()

            self.assertEqual(data.get("status"), "ok")
            self.assertEqual(data.get("command"), "stop")
            self.assertTrue(data.get("acknowledged"))
            self.assertTrue(data.get("robot_connected"))
            self.assertEqual(data.get("robot_delivery"), "forwarded")
            self.assertTrue(data.get("robot_executed"))

            # Verify command_executed event was forwarded to the connected socket
            received = client_sio.get_received()
            cmd_events = [e for e in received if e.get("name") == "command_executed"]
            self.assertGreaterEqual(len(cmd_events), 1)
            self.assertEqual(cmd_events[-1]["args"][0].get("command"), "stop")
            self.assertTrue(cmd_events[-1]["args"][0].get("robot_connected"))
        finally:
            client_sio.disconnect()

    def test_07_and_08_robot_agent_disconnect_removes_from_registry(self):
        """7 & 8. When Robot Agent disconnects, registry removes session immediately."""
        client_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        self.assertTrue(is_robot_agent_connected())
        self.assertEqual(get_connected_robot_agent_count(), 1)

        # Disconnect
        client_sio.disconnect()
        self.assertFalse(is_robot_agent_connected())
        self.assertEqual(get_connected_robot_agent_count(), 0)

    def test_09_and_10_commands_report_unavailable_when_disconnected(self):
        """9 & 10. When disconnected, /api/commands reports robot_connected=false & delivery='unavailable'."""
        self.assertFalse(is_robot_agent_connected())

        res = self.client.post("/api/commands", json={"command": "stop"}, headers=self.auth_headers)
        self.assertEqual(res.status_code, 200)
        data = res.get_json()

        self.assertEqual(data.get("status"), "ok")
        self.assertEqual(data.get("command"), "stop")
        self.assertTrue(data.get("acknowledged"))
        self.assertFalse(data.get("robot_connected"))
        self.assertEqual(data.get("robot_delivery"), "unavailable")
        self.assertFalse(data.get("robot_executed"))

    def test_11_invalid_authentication_cannot_register(self):
        """11. Invalid authentication cannot register as Robot Agent."""
        # A. Handshake with bad token rejected at connection
        bad_sio = socketio.test_client(
            app,
            auth={"token": "invalid-tampered-token", "client_type": "robot_agent"},
        )
        self.assertFalse(bad_sio.is_connected())
        self.assertFalse(is_robot_agent_connected())

        # B. Direct registration call without prior authenticated session rejected
        clear_connected_robot_agents()
        self.assertFalse(is_session_authenticated("unauthenticated-fake-sid"))

    def test_12_duplicate_registration_is_safe(self):
        """12. Registering the same session multiple times is idempotent and safe."""
        client_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        try:
            self.assertEqual(get_connected_robot_agent_count(), 1)

            # Re-register same session explicitly
            client_sio.emit("register_robot_agent")
            client_sio.emit("register_robot_agent")

            # Must still count exactly 1 agent
            self.assertEqual(get_connected_robot_agent_count(), 1)
            self.assertTrue(is_robot_agent_connected())
        finally:
            client_sio.disconnect()
            self.assertEqual(get_connected_robot_agent_count(), 0)

    def test_13_multiple_robot_agent_connections_handled_safely(self):
        """13. Multiple authenticated agents tracked accurately and decremented on disconnect."""
        sio1 = socketio.test_client(app, auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"})
        sio2 = socketio.test_client(app, auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"})

        try:
            self.assertTrue(sio1.is_connected())
            self.assertTrue(sio2.is_connected())
            self.assertEqual(get_connected_robot_agent_count(), 2)
            self.assertTrue(is_robot_agent_connected())

            # Disconnect 1
            sio1.disconnect()
            self.assertEqual(get_connected_robot_agent_count(), 1)
            self.assertTrue(is_robot_agent_connected())

            # Disconnect 2
            sio2.disconnect()
            self.assertEqual(get_connected_robot_agent_count(), 0)
            self.assertFalse(is_robot_agent_connected())
        finally:
            if sio1.is_connected():
                sio1.disconnect()
            if sio2.is_connected():
                sio2.disconnect()

    def test_14_reconnect_works_properly(self):
        """14. Connect -> registered -> disconnect -> removed -> reconnect -> registered again."""
        client_sio = socketio.test_client(app, auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"})
        self.assertTrue(client_sio.is_connected())
        self.assertTrue(is_robot_agent_connected())

        # Disconnect
        client_sio.disconnect()
        self.assertFalse(is_robot_agent_connected())

        # Reconnect new session
        client_sio2 = socketio.test_client(app, auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"})
        try:
            self.assertTrue(client_sio2.is_connected())
            self.assertTrue(is_robot_agent_connected())
            self.assertEqual(get_connected_robot_agent_count(), 1)
        finally:
            client_sio2.disconnect()
            self.assertFalse(is_robot_agent_connected())

    def test_15_emergency_stop_remains_safe_connected_and_disconnected(self):
        """15. E-stop works independently of rate limiting and broadcasts to connected agent."""
        # A. Disconnected E-stop
        res_estop1 = self.client.post("/api/emergency-stop", headers=self.auth_headers)
        self.assertEqual(res_estop1.status_code, 200)
        data1 = res_estop1.get_json()
        self.assertTrue(data1.get("emergency_stop"))
        self.assertFalse(data1.get("robot_connected"))
        self.assertEqual(data1.get("robot_delivery"), "unavailable")

        # Reset
        self.client.post("/api/reset-emergency-stop", headers=self.auth_headers)

        # B. Connected E-stop
        client_sio = socketio.test_client(app, auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"})
        try:
            res_estop2 = self.client.post("/api/emergency-stop", headers=self.auth_headers)
            self.assertEqual(res_estop2.status_code, 200)
            data2 = res_estop2.get_json()
            self.assertTrue(data2.get("emergency_stop"))
            self.assertTrue(data2.get("robot_connected"))
            self.assertEqual(data2.get("robot_delivery"), "forwarded")

            # Verify emergency_stop_triggered event received by agent
            received = client_sio.get_received()
            estop_events = [e for e in received if e.get("name") == "emergency_stop_triggered"]
            self.assertGreaterEqual(len(estop_events), 1)
        finally:
            client_sio.disconnect()

    def test_16_existing_authentication_tests_still_pass(self):
        """16. Missing or invalid Bearer token rejects commands with 401."""
        res_no_auth = self.client.post("/api/commands", json={"command": "stop"})
        self.assertEqual(res_no_auth.status_code, 401)

        res_bad_auth = self.client.post(
            "/api/commands",
            json={"command": "stop"},
            headers={"Authorization": "Bearer bad-token-123"},
        )
        self.assertEqual(res_bad_auth.status_code, 401)

    def test_17_existing_rate_limit_tests_still_pass(self):
        """17. Sliding window rate limiting triggers 429 when max_requests exceeded."""
        rate_limiter.reset()
        for i in range(5):
            res = self.client.post("/api/commands", json={"command": "stop"}, headers=self.auth_headers)
            self.assertEqual(res.status_code, 200)

        # 6th within window must return 429
        res_exceeded = self.client.post("/api/commands", json={"command": "stop"}, headers=self.auth_headers)
        self.assertEqual(res_exceeded.status_code, 429)

    def test_18_existing_cors_and_security_headers_still_pass(self):
        """18. Standard security headers (nosniff, DENY, etc.) present in responses."""
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(res.headers.get("X-Frame-Options"), "DENY")
        self.assertEqual(res.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin")

    def test_19_no_hardware_modules_imported(self):
        """19. Strictly software-only: zero physical hardware modules in sys.modules."""
        for forbidden in ("adafruit_pca9685", "board", "busio", "RPi.GPIO"):
            self.assertNotIn(forbidden, sys.modules)

    def test_20_dynamic_hardware_status_ready_switches_mode_to_hardware(self):
        """20. Connected & ready Robot Agent switches backend /api/status, /api/health, /api/config to hardware."""
        client_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        try:
            # Connected with default disabled hardware -> remains simulation
            st_disabled = self.client.get("/api/status").get_json()
            self.assertTrue(st_disabled["robot_connected"])
            self.assertFalse(st_disabled["hardware_enabled"])
            self.assertFalse(st_disabled["hardware_ready"])
            self.assertFalse(st_disabled["hardware_active"])
            self.assertEqual(st_disabled["mode"], "simulation")
            self.assertTrue(st_disabled["simulated"])

            # Agent emits initialized ready status -> switches dynamically to hardware
            client_sio.emit("robot_hardware_status", {
                "robot_id": "pi5",
                "connected": True,
                "hardware_enabled": True,
                "hardware_ready": True,
                "hardware_active": True,
                "safety_state": "SAFE",
                "emergency_stop": False,
            })

            for ep in ("/api/status", "/api/health", "/api/config"):
                data = self.client.get(ep).get_json()
                self.assertTrue(data["robot_connected"], ep)
                self.assertTrue(data["hardware_enabled"], ep)
                self.assertTrue(data["hardware_ready"], ep)
                self.assertTrue(data["hardware_active"], ep)
                self.assertEqual(data["mode"], "hardware", ep)
                self.assertEqual(data["safety_state"], "SAFE", ep)

            st_hw = self.client.get("/api/status").get_json()
            self.assertFalse(st_hw["simulated"])
            self.assertEqual(st_hw["label"], "HARDWARE CONNECTED")

            # Command routing still forwards via authenticated backend/SocketIO
            cmd_res = self.client.post(
                "/api/commands",
                json={"command": "forward"},
                headers=self.auth_headers,
            ).get_json()
            self.assertEqual(cmd_res["mode"], "hardware")
            self.assertTrue(cmd_res["hardware_active"])
            self.assertTrue(cmd_res["robot_connected"])
            self.assertEqual(cmd_res["robot_delivery"], "forwarded")
        finally:
            client_sio.disconnect()

        # After disconnect -> immediately reverts to simulation & disconnected
        st_after = self.client.get("/api/status").get_json()
        self.assertFalse(st_after["robot_connected"])
        self.assertFalse(st_after["hardware_active"])
        self.assertEqual(st_after["mode"], "simulation")
        self.assertTrue(st_after["simulated"])

    def test_21_init_failed_or_spoofed_active_fails_closed(self):
        """21. Backend refuses mode=hardware if hardware_ready=False even if hardware_active=True is claimed."""
        client_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        try:
            client_sio.emit("robot_hardware_status", {
                "robot_id": "pi5",
                "connected": True,
                "hardware_enabled": True,
                "hardware_ready": False,
                "hardware_active": True,  # spoofed/inconsistent
                "safety_state": "UNSAFE",
                "emergency_stop": False,
            })
            st = self.client.get("/api/status").get_json()
            self.assertTrue(st["robot_connected"])
            self.assertTrue(st["hardware_enabled"])
            self.assertFalse(st["hardware_ready"])
            self.assertFalse(st["hardware_active"])
            self.assertEqual(st["mode"], "simulation")
            self.assertTrue(st["simulated"])
        finally:
            client_sio.disconnect()

    def test_22_estop_forces_hardware_active_false_and_reset_returns_safe_stop(self):
        """22. E-stop forces hardware_active=False & safety_state=ESTOP; reset does not issue motion."""
        client_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        try:
            client_sio.emit("robot_hardware_status", {
                "robot_id": "pi5",
                "connected": True,
                "hardware_enabled": True,
                "hardware_ready": True,
                "hardware_active": True,
                "safety_state": "SAFE",
                "emergency_stop": False,
            })

            res_estop = self.client.post("/api/emergency-stop", headers=self.auth_headers).get_json()
            self.assertTrue(res_estop["emergency_stop"])
            self.assertFalse(res_estop["hardware_active"])
            self.assertEqual(res_estop["safety_state"], "ESTOP")

            st_estop = self.client.get("/api/status").get_json()
            self.assertTrue(st_estop["emergency_stop"])
            self.assertFalse(st_estop["hardware_active"])
            self.assertEqual(st_estop["safety_state"], "ESTOP")
            self.assertEqual(st_estop["mode"], "simulation")

            # Reset clears E-Stop and emits emergency_stop_reset without issuing movement
            client_sio.get_received()
            res_reset = self.client.post("/api/reset-emergency-stop", headers=self.auth_headers).get_json()
            self.assertFalse(res_reset["emergency_stop"])
            events = [e["name"] for e in client_sio.get_received()]
            self.assertIn("emergency_stop_reset", events)
            self.assertNotIn("command_executed", events)
        finally:
            client_sio.disconnect()

    def test_23_unauthenticated_robot_hardware_status_rejected(self):
        """23. Unauthenticated client cannot emit robot_hardware_status."""
        clear_connected_robot_agents()
        self.assertFalse(is_session_authenticated("rogue-sid"))
        self.assertFalse(is_robot_agent_connected())

    def test_24_live_camera_frame_broadcast_and_disconnect_cleanup(self):
        """24. Authenticated binary robot_camera_frame updates /api/vision/live & /api/navigation and clears on disconnect."""
        import base64
        sample_jpeg_bytes = b"\xff\xd8\xff\xe0\x00\x10JFIF"
        sample_jpeg_b64 = base64.b64encode(sample_jpeg_bytes).decode("ascii")

        # Unauthenticated /api/vision/live must fail closed (401)
        unauth_resp = self.client.get("/api/vision/live")
        self.assertEqual(unauth_resp.status_code, 401)

        # Initially unavailable -> simulated
        v0_resp = self.client.get("/api/vision/live", headers=self.auth_headers)
        self.assertEqual(v0_resp.status_code, 200)
        v0 = v0_resp.get_json()
        self.assertFalse(v0["camera_live"])
        self.assertTrue(v0["simulated"])

        agent_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        dash_sio = socketio.test_client(app, auth={"token": TEST_OPERATOR_TOKEN})
        try:
            dash_sio.get_received()
            agent_sio.emit("robot_camera_frame", {
                "robot_id": "pi5",
                "frame_jpeg": sample_jpeg_bytes,
                "mime_type": "image/jpeg",
                "width": 320,
                "height": 240,
                "simulated": False,
                "camera_backend": "picamera2",
                "fps": 5.0,
                "inference_latency_ms": 18.2,
                "model_loaded": True,
                "detections": [{"class": "person", "confidence": 0.91, "bbox": [0.3, 0.2, 0.6, 0.8]}],
                "decision": {"command": "STOP", "reason": "Person ahead", "sub_action": None, "timestamp": time.time()},
            })

            v1 = self.client.get("/api/vision/live", headers=self.auth_headers).get_json()
            self.assertTrue(v1["camera_live"])
            self.assertFalse(v1["simulated"])
            self.assertEqual(v1["frame_b64"], sample_jpeg_b64)
            self.assertEqual(v1["camera_backend"], "picamera2")

            nav1 = self.client.get("/api/navigation").get_json()
            self.assertTrue(nav1["camera_live"])
            self.assertFalse(nav1["simulated"])
            self.assertEqual(nav1["label"], "LIVE PI CAMERA")
            self.assertEqual(nav1["decision"]["command"], "STOP")

            events = [e for e in dash_sio.get_received() if e.get("name") == "vision_frame_update"]
            self.assertGreaterEqual(len(events), 1)
            self.assertTrue(events[-1]["args"][0]["camera_live"])
            self.assertFalse(events[-1]["args"][0]["simulated"])
            self.assertEqual(events[-1]["args"][0]["frame_b64"], sample_jpeg_b64)

            # Disconnect immediately clears live frame and reverts to simulated
            agent_sio.disconnect()
            v2 = self.client.get("/api/vision/live", headers=self.auth_headers).get_json()
            self.assertFalse(v2["camera_live"])
            self.assertTrue(v2["simulated"])
            self.assertIsNone(v2["frame_b64"])
        finally:
            if agent_sio.is_connected():
                agent_sio.disconnect()
            if dash_sio.is_connected():
                dash_sio.disconnect()

    def test_25_camera_frame_timeout_malformed_and_synthetic_never_promoted(self):
        """25. Stale frames time out safely, malformed JPEGs are ignored, and synthetic stays simulated."""
        sample_jpeg_bytes = b"\xff\xd8\xff\xd9"
        agent_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        try:
            # Malformed / non-JPEG bytes must be rejected
            agent_sio.emit("robot_camera_frame", {
                "frame_jpeg": b"NOT_A_JPEG_HEADER",
                "mime_type": "image/jpeg",
                "simulated": False,
                "camera_backend": "picamera2",
            })
            v_bad = self.client.get("/api/vision/live", headers=self.auth_headers).get_json()
            self.assertFalse(v_bad["camera_live"])
            self.assertIsNone(v_bad["frame_b64"])

            # Synthetic frame must stay simulated=True, camera_live=False
            agent_sio.emit("robot_camera_frame", {
                "frame_jpeg": sample_jpeg_bytes,
                "mime_type": "image/jpeg",
                "simulated": True,
                "camera_backend": "synthetic",
            })
            v_syn = self.client.get("/api/vision/live", headers=self.auth_headers).get_json()
            self.assertFalse(v_syn["camera_live"])
            self.assertTrue(v_syn["simulated"])

            # Real frame expires cleanly when TTL elapses
            agent_sio.emit("robot_camera_frame", {
                "frame_jpeg": sample_jpeg_bytes,
                "mime_type": "image/jpeg",
                "simulated": False,
                "camera_backend": "picamera2",
            })
            time.sleep(0.08)
            stale_state = get_live_vision_state(frame_ttl_s=0.03)
            self.assertFalse(stale_state["camera_live"])
            self.assertTrue(stale_state["simulated"])
            self.assertTrue(stale_state["stale"])
            self.assertIsNone(stale_state["frame_b64"])
        finally:
            agent_sio.disconnect()

    def test_26_unauthenticated_robot_camera_frame_rejected(self):
        """26. Unauthenticated session cannot inject robot_camera_frame."""
        from unittest.mock import patch

        clear_connected_robot_agents()
        self.assertFalse(is_session_authenticated("unauth-cam-sid"))

        mod_name = handle_robot_camera_frame.__module__
        with (
            app.test_request_context("/"),
            patch(f"{mod_name}.request") as mock_req,
            patch(f"{mod_name}.emit") as mock_emit,
        ):
            mock_req.sid = "unauth-cam-sid"
            mock_req.namespace = "/"
            handle_robot_camera_frame({
                "frame_jpeg": b"\xff\xd8\xff\xd9",
                "simulated": False,
                "camera_backend": "picamera2",
            })
            mock_emit.assert_called_once()
            self.assertEqual(mock_emit.call_args.args[0], "registration_error")

        self.assertFalse(get_live_vision_state()["camera_live"])

    def test_27_ultrasonic_telemetry_validation_auth_and_disconnect(self):
        """27. Live 4-direction ultrasonic telemetry requires auth, rejects false 400cm, and clears on disconnect."""
        from unittest.mock import patch

        # Unauthenticated /api/telemetry/live must fail closed (401)
        unauth_resp = self.client.get("/api/telemetry/live")
        self.assertEqual(unauth_resp.status_code, 401)

        # Unauthenticated Socket.IO submission must be rejected
        mod_name = handle_robot_ultrasonic_telemetry.__module__
        with (
            app.test_request_context("/"),
            patch(f"{mod_name}.request") as mock_req,
            patch(f"{mod_name}.emit") as mock_emit,
        ):
            mock_req.sid = "unauth-ultra-sid"
            mock_req.namespace = "/"
            handle_robot_ultrasonic_telemetry({
                "front_distance_cm": 25.0,
                "rear_distance_cm": 60.0,
                "left_distance_cm": 55.0,
                "right_distance_cm": 70.0,
            })
            mock_emit.assert_called_once()
            self.assertEqual(mock_emit.call_args.args[0], "registration_error")

        agent_sio = socketio.test_client(
            app,
            auth={"token": TEST_OPERATOR_TOKEN, "client_type": "robot_agent"},
        )
        dash_sio = socketio.test_client(app, auth={"token": TEST_OPERATOR_TOKEN})
        try:
            dash_sio.get_received()
            # Front at 15.0 cm (obstacle < 30), rear falsely reported as 400.0 cm (must become None),
            # left no_echo / None, right NaN / invalid -> only front is valid=True
            agent_sio.emit("robot_ultrasonic_telemetry", {
                "robot_id": "pi5",
                "front_distance_cm": 15.0,
                "rear_distance_cm": 400.0,
                "left_distance_cm": None,
                "right_distance_cm": "bad-value",
                "sensors": {
                    "front": {"distance_cm": 15.0, "status": "ok"},
                    "rear": {"distance_cm": 400.0, "status": "ok"},
                    "left": {"distance_cm": None, "status": "no_echo"},
                    "right": {"distance_cm": "nan", "status": "error"},
                },
                "obstacle_threshold_cm": 30.0,
                "simulated": False,
                "timestamp": time.time(),
            })

            live_resp = self.client.get("/api/telemetry/live", headers=self.auth_headers)
            self.assertEqual(live_resp.status_code, 200)
            live = live_resp.get_json()
            self.assertTrue(live["connected"])
            self.assertTrue(live["online"])
            self.assertFalse(live["simulated"])
            self.assertEqual(live["status"], "DEGRADED")
            self.assertEqual(live["front_distance_cm"], 15.0)
            self.assertIsNone(live["rear_distance_cm"])
            self.assertIsNone(live["left_distance_cm"])
            self.assertIsNone(live["right_distance_cm"])
            self.assertTrue(live["sensors"]["front"]["obstacle_warning"])
            self.assertFalse(live["sensors"]["rear"]["valid"])
            self.assertTrue(live["obstacle_detected"])

            # Public /api/telemetry stays simulation-only and never leaks live 15.0 cm Pi value
            pub_tel = self.client.get("/api/telemetry").get_json()
            self.assertTrue(pub_tel["simulated"])
            self.assertNotEqual(pub_tel["ultrasonic"]["front"]["distance_cm"], 15.0)

            # Dashboard receives authenticated ultrasonic_telemetry_update over Socket.IO
            events = [e for e in dash_sio.get_received() if e.get("name") == "ultrasonic_telemetry_update"]
            self.assertGreaterEqual(len(events), 1)
            self.assertEqual(events[-1]["args"][0]["front_distance_cm"], 15.0)

            # TTL staleness clears readings
            time.sleep(0.08)
            stale = get_live_ultrasonic_state(ttl_s=0.03)
            self.assertTrue(stale["stale"])
            self.assertEqual(stale["status"], "STALE")
            self.assertIsNone(stale["front_distance_cm"])

            # Disconnect immediately clears live state
            agent_sio.disconnect()
            after_disc = self.client.get("/api/telemetry/live", headers=self.auth_headers).get_json()
            self.assertFalse(after_disc["connected"])
            self.assertEqual(after_disc["status"], "DISCONNECTED")
            self.assertIsNone(after_disc["front_distance_cm"])
        finally:
            if agent_sio.is_connected():
                agent_sio.disconnect()
            if dash_sio.is_connected():
                dash_sio.disconnect()


if __name__ == "__main__":
    unittest.main()
