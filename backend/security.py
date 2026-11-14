"""
SpotMicro Web Dashboard - Security Stage 1 Module
=================================================
Centralized security primitives for SpotMicro Control Backend:
- Constant-time Bearer token authentication
- In-memory sliding-window rate limiting per client IP
- Strict CORS resolution (no wildcard fallback, no localhost in production)
- Security response headers
- Input validation helpers for commands and logs
- Global JSON error handlers (no stack traces in production)
- Socket.IO connection handshake authentication
"""

from __future__ import annotations

import collections
import hmac
import logging
import math
import os
import threading
import time
from functools import wraps
from typing import Any, Callable, Dict, List, Optional, Tuple

from flask import Flask, Response, jsonify, request
from flask_socketio import ConnectionRefusedError

logger = logging.getLogger("SpotMicroBackend.Security")


def is_production_environment() -> bool:
    """Determines if the application is running in a production environment."""
    return bool(
        os.environ.get("RENDER")
        or os.environ.get("ENVIRONMENT", "").lower() == "production"
        or os.environ.get("FLASK_ENV", "").lower() == "production"
    )


def is_development_or_test_environment() -> bool:
    """
    Determines if the application is explicitly running in a development or test environment.
    Fails closed: returns False for production, Render, Pi, Docker, VM, or unknown environments.
    """
    if is_production_environment():
        return False
    env = os.environ.get("ENVIRONMENT", "").strip().lower()
    flask_env = os.environ.get("FLASK_ENV", "").strip().lower()
    return env in ("development", "test") or flask_env in ("development", "test")


def get_operator_token() -> str:
    """
    Retrieves the configured operator API token from the environment.
    In explicitly declared development/test environments, permits a development fallback if unset.
    In all other environments (production, Pi, Docker, VM, Render, unknown), fails closed.
    """
    token = os.environ.get("OPERATOR_API_TOKEN", "").strip()
    if not token:
        if is_development_or_test_environment():
            return "spotmicro-dev-operator-token"
        raise RuntimeError(
            "OPERATOR_API_TOKEN environment variable is required. "
            "Non-development environments fail closed."
        )
    return token


def verify_operator_token(token: Optional[str]) -> bool:
    """
    Constant-time verification of the provided operator token against
    the server's configured OPERATOR_API_TOKEN.
    Fails closed if the operator token is not configured or cannot be retrieved.
    """
    if not token or not isinstance(token, str):
        return False
    try:
        expected = get_operator_token()
    except RuntimeError:
        return False
    if not expected:
        return False
    return hmac.compare_digest(token.strip().encode("utf-8"), expected.encode("utf-8"))


def require_operator_token(f: Callable) -> Callable:
    """
    Flask route decorator enforcing Bearer token authentication on state-changing endpoints.
    Header format: Authorization: Bearer <token>
    Returns 401 JSON on missing or invalid token.
    """
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "").strip()
        if not auth_header or not auth_header.startswith("Bearer "):
            return jsonify({"error": "Authentication required"}), 401
        
        token = auth_header[7:].strip()
        if not verify_operator_token(token):
            return jsonify({"error": "Authentication required"}), 401
        
        return f(*args, **kwargs)
    return decorated


def get_secret_key() -> str:
    """
    Retrieves SECRET_KEY for Flask session signing.
    In production, raises an exception if SECRET_KEY is missing or insecure.
    In development, generates or uses a development-only key,
    never the known insecure hardcoded production key.
    """
    key = os.environ.get("SECRET_KEY", "").strip()
    if is_production_environment():
        if not key or key == "spotmicro-dev-sim-key-9281":
            raise RuntimeError(
                "SECRET_KEY environment variable is required and must not use insecure default in production."
            )
        return key

    if not key or key == "spotmicro-dev-sim-key-9281":
        return os.environ.get("DEV_SECRET_KEY") or "spotmicro-dev-local-secret-do-not-use-in-prod"
    return key


def resolve_cors_origins() -> List[str]:
    """
    Resolves strictly allowed CORS origins.
    Production:
      - Requires exact origins via CORS_ALLOWED_ORIGINS.
      - Fails safely (empty list) if missing.
      - Rejects wildcards ('*' or '*.domain').
      - Excludes localhost/127.0.0.1.
    Development:
      - Allows localhost/127.0.0.1 dev servers.
    """
    env_origins = os.environ.get("CORS_ALLOWED_ORIGINS", "").strip()
    if is_production_environment():
        if not env_origins:
            logger.warning("Production environment detected but CORS_ALLOWED_ORIGINS is empty. Disabling cross-origin access.")
            return []
        
        origins = []
        for orig in env_origins.split(","):
            cleaned = orig.strip()
            if not cleaned:
                continue
            if "*" in cleaned:
                logger.warning(f"Wildcard pattern '{cleaned}' rejected in production CORS.")
                continue
            if "localhost" in cleaned or "127.0.0.1" in cleaned:
                logger.warning(f"Localhost origin '{cleaned}' ignored in production CORS.")
                continue
            origins.append(cleaned)
        return list(dict.fromkeys(origins))
    
    # Local development
    default_dev_origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    if not env_origins:
        return default_dev_origins
    
    parsed = [orig.strip() for orig in env_origins.split(",") if orig.strip() and "*" not in orig]
    return list(dict.fromkeys(default_dev_origins + parsed))


class RateLimiter:
    """
    Thread-safe, sliding-window rate limiter per client IP and endpoint.
    """
    def __init__(self):
        self._lock = threading.Lock()
        self._history: Dict[str, collections.deque] = collections.defaultdict(collections.deque)
        self._last_cleanup = time.time()

    def is_allowed(self, key: str, max_requests: int, window_seconds: float) -> bool:
        now = time.time()
        with self._lock:
            if now - self._last_cleanup > 60.0:
                self._cleanup(now)
            
            queue = self._history[key]
            cutoff = now - window_seconds
            while queue and queue[0] <= cutoff:
                queue.popleft()
            
            if len(queue) >= max_requests:
                return False
            
            queue.append(now)
            return True

    def _cleanup(self, now: float):
        self._last_cleanup = now
        stale_keys = [k for k, q in self._history.items() if not q or q[-1] < now - 3600.0]
        for k in stale_keys:
            del self._history[k]

    def reset(self):
        """Clears rate limiter history (for unit test isolation)."""
        with self._lock:
            self._history.clear()


rate_limiter = RateLimiter()


def rate_limit(endpoint_name: str, max_requests: int, window_seconds: float) -> Callable:
    """Decorator applying sliding-window rate limit per client IP."""
    def decorator(f: Callable) -> Callable:
        @wraps(f)
        def wrapper(*args, **kwargs):
            client_ip = request.remote_addr or "127.0.0.1"
            key = f"{endpoint_name}:{client_ip}"
            
            if not rate_limiter.is_allowed(key, max_requests=max_requests, window_seconds=window_seconds):
                return jsonify({"error": "Rate limit exceeded"}), 429
            
            return f(*args, **kwargs)
        return wrapper
    return decorator


def validate_command_parameters(duration_raw: Any, speed_raw: Any) -> Tuple[bool, float, float, str]:
    """
    Validates command speed (0.1 <= speed <= 2.0) and duration (0.1 <= duration <= 5.0).
    Rejects non-numeric, string, boolean, NaN, Infinity, negative, or out-of-range values.
    """
    for name, val in [("duration", duration_raw), ("speed", speed_raw)]:
        if val is not None:
            if isinstance(val, (bool, str)) or not isinstance(val, (int, float)):
                return False, 0.0, 0.0, f"Invalid {name}: must be numeric (int or float, not string or boolean)."
            if not math.isfinite(val):
                return False, 0.0, 0.0, f"Invalid {name}: must be finite (not NaN or Infinity)."
    
    d = float(duration_raw) if duration_raw is not None else 1.0
    s = float(speed_raw) if speed_raw is not None else 1.0
    
    if not (0.1 <= s <= 2.0):
        return False, 0.0, 0.0, f"Invalid speed {s}: speed must be between 0.1 and 2.0."
    
    if not (0.1 <= d <= 5.0):
        return False, 0.0, 0.0, f"Invalid duration {d}: duration must be between 0.1 and 5.0."
    
    return True, d, s, ""


def validate_logs_limit(limit_raw: Any) -> Tuple[bool, int, str]:
    """
    Validates logs limit parameter (integer between 1 and 100).
    """
    if limit_raw is None or limit_raw == "":
        return True, 50, ""
    if isinstance(limit_raw, bool):
        return False, 0, "Invalid limit parameter (must be integer between 1 and 100)"
    
    if isinstance(limit_raw, str):
        cleaned = limit_raw.strip()
        if not (cleaned.isdigit() or (cleaned.startswith('-') and cleaned[1:].isdigit())):
            return False, 0, "Invalid limit parameter (must be integer between 1 and 100)"
        try:
            val = int(cleaned)
        except ValueError:
            return False, 0, "Invalid limit parameter (must be integer between 1 and 100)"
    elif isinstance(limit_raw, int):
        val = limit_raw
    else:
        return False, 0, "Invalid limit parameter (must be integer between 1 and 100)"
    
    if not (1 <= val <= 100):
        return False, 0, "Invalid limit parameter (must be integer between 1 and 100)"
    
    return True, val, ""


def apply_security_headers(response: Response) -> Response:
    """Injects standard HTTP security headers into all responses."""
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.is_secure or is_production_environment():
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


def authenticate_socket_connection(auth: Optional[Dict[str, Any]]) -> bool:
    """
    Validates the handshake auth object for WebSocket connections.
    Expected: auth: {"token": "<operator token>"}
    """
    if not auth or not isinstance(auth, dict):
        return False
    token = auth.get("token")
    return verify_operator_token(token)


def register_security_error_handlers(app: Flask):
    """Registers standardized JSON error handlers that never expose stack traces."""
    @app.errorhandler(400)
    def handle_400(err):
        msg = getattr(err, "description", "Bad Request")
        if isinstance(msg, dict):
            return jsonify(msg), 400
        return jsonify({"error": str(msg) if str(msg) else "Bad Request"}), 400

    @app.errorhandler(401)
    def handle_401(err):
        return jsonify({"error": "Authentication required"}), 401

    @app.errorhandler(403)
    def handle_403(err):
        return jsonify({"error": "Forbidden"}), 403

    @app.errorhandler(404)
    def handle_404(err):
        return jsonify({"error": "Resource not found"}), 404

    @app.errorhandler(429)
    def handle_429(err):
        return jsonify({"error": "Rate limit exceeded"}), 429

    @app.errorhandler(500)
    def handle_500(err):
        logger.error("Internal server error: %s", err, exc_info=True)
        return jsonify({"error": "Internal server error"}), 500

    @app.errorhandler(Exception)
    def handle_unhandled_exception(err):
        from werkzeug.exceptions import HTTPException
        if isinstance(err, HTTPException):
            return jsonify({"error": err.description}), err.code
        logger.error("Unhandled server exception: %s", err, exc_info=True)
        return jsonify({"error": "Internal server error"}), 500
