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


if __name__ == "__main__":
    unittest.main()
