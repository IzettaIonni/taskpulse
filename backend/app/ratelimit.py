"""Failed-login limiter (contract v1.2): 5 failures per (client IP, email) in 15 minutes → 429 TOO_MANY_ATTEMPTS.

Keyed by IP *and* email, so a stranger guessing one person's password from their own IP blocks only themselves,
and one IP can't spray one password across many accounts faster than 5 tries per account per window.
In memory: the API runs as a single uvicorn worker (see Dockerfile); a restart clears the counters, which is
acceptable for this threat model. Several workers would need a shared store (Redis or a table).
"""
import math
import threading
import time
from collections import deque

MAX_FAILURES = 5
WINDOW_SECONDS = 15 * 60


def _clock() -> float:
    return time.monotonic()


class LoginLimiter:
    def __init__(self, max_failures: int = MAX_FAILURES, window: float = WINDOW_SECONDS):
        self.max_failures = max_failures
        self.window = window
        self._failures: dict[tuple[str, str], deque[float]] = {}
        self._lock = threading.Lock()

    def _recent(self, key: tuple[str, str], now: float) -> deque[float]:
        q = self._failures.get(key)
        if q is None:
            return deque()
        while q and q[0] <= now - self.window:
            q.popleft()
        if not q:
            del self._failures[key]
        return q

    def retry_after(self, key: tuple[str, str]) -> int | None:
        """Seconds until the next attempt is allowed, or None if not blocked."""
        now = _clock()
        with self._lock:
            q = self._recent(key, now)
            if len(q) < self.max_failures:
                return None
            return max(1, math.ceil(q[0] + self.window - now))

    def fail(self, key: tuple[str, str]) -> None:
        now = _clock()
        with self._lock:
            self._recent(key, now)
            self._failures.setdefault(key, deque()).append(now)
            if len(self._failures) > 10_000:  # bound memory: drop keys whose failures have all expired
                for k in list(self._failures):
                    self._recent(k, now)

    def reset(self, key: tuple[str, str]) -> None:
        with self._lock:
            self._failures.pop(key, None)

    def reset_email(self, email: str) -> None:
        """After a password reset the account owner should not stay locked out by earlier failures."""
        with self._lock:
            for k in [k for k in self._failures if k[1] == email]:
                del self._failures[k]

    def clear(self) -> None:
        with self._lock:
            self._failures.clear()


login_limiter = LoginLimiter()

# Reset-link requests: at most 3 emails per (client IP, email) in 15 minutes; extra requests still get 204.
reset_limiter = LoginLimiter(max_failures=3)
