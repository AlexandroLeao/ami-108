import json
import re

_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
_CODES = {
    "NOT_AUTHORIZED", "INVALID_INPUT", "INTERNAL_ERROR", "UNAUTHORIZED_CONTEXT",
    "UNAVAILABLE", "TIMEOUT", "INVALID_OUTPUT", "BUDGET_EXCEEDED",
}


def trusted_id(values: list[str]) -> str | None:
    if len(values) == 1 and len(values[0]) == 36 and _UUID.fullmatch(values[0]):
        return values[0]
    return None


def write_log(
    timestamp: str, correlation_id: str, status: int, duration_ms: int, code: str | None
) -> None:
    entry: dict[str, str | int] = {
        "timestamp": timestamp,
        "service": "ai",
        "event": "generation.completed",
        "correlationId": correlation_id,
        "severity": "error" if status >= 500 else "warn" if status >= 400 or code else "info",
        "statusCode": status,
        "durationMs": duration_ms,
    }
    if code in _CODES and code is not None:
        entry["errorCode"] = code
    print(json.dumps(entry), flush=True)
