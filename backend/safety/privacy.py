"""Best-effort secret guard, not a general-purpose DLP system."""
import re

SECRET = re.compile(r"\b(?:bearer\s+\S+|sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]+|AIza[A-Za-z0-9_-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)|(?:password|passwd|api[_ -]?key|secret|token)\s*[:=]\s*\S+", re.I)

def contains_secret(value: str) -> bool:
    return bool(SECRET.search(value))
