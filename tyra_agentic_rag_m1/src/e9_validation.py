"""E9 conservative numerical-text consistency audit.

Checks only objectively falsifiable, explicit claims; never sets normal/anomaly
labels from magnitude thresholds and never reads ground-truth data.
"""
from __future__ import annotations

import re

_NUMBER_PAIR = re.compile(r"\bfrom\s+(-?\d+(?:\.\d+)?)\s*(?:°?[a-zA-Z%]*)?\s+to\s+(-?\d+(?:\.\d+)?)\b", re.I)
_5M = re.compile(r"(?:\b(?:5|five)[- ]minute(?:s)?\b|\bwithin\s+(?:5|five)\s+minutes?\b)", re.I)
_RISE = re.compile(r"\b(?:increas(?:e|ed)|r(?:ise|ose)|climb(?:ed)?|jump(?:ed)?)\b", re.I)
_FALL = re.compile(r"\b(?:decreas(?:e|ed)|fell|fall|drop(?:ped)?|declin(?:e|ed))\b", re.I)


def audit_numeric_prose(explanation: str, facts: dict) -> list[str]:
    """Flag falsifiable errors in explicit 'from X to Y (within 5 minutes)' claims.

    Does not attempt general English semantic parsing; absence of a flag does not
    mean an explanation or fault label is correct.
    """
    if not isinstance(explanation, str):
        return []
    issues: list[str] = []
    pairs = facts.get("_consecutive_5m_pairs", [])
    for match in _NUMBER_PAIR.finditer(explanation):
        a, b = float(match.group(1)), float(match.group(2))
        # A tight context prevents attaching a later unrelated '5 minutes'.
        window = explanation[max(0, match.start() - 65):min(len(explanation), match.end() + 55)]
        before = explanation[max(0, match.start() - 60):match.start()]
        if _5M.search(window):
            if not any(abs(x - a) <= .011 and abs(y - b) <= .011 for x, y in pairs):
                issues.append(f"Unverified consecutive-five-minute change from {a:g} to {b:g}")
        # Validate direction only if the descriptor directly precedes this pair.
        descriptor = before[-48:]
        rises = list(_RISE.finditer(descriptor))
        falls = list(_FALL.finditer(descriptor))
        if rises or falls:
            last_rise = rises[-1].start() if rises else -1
            last_fall = falls[-1].start() if falls else -1
            if last_rise > last_fall and b <= a:
                issues.append(f"Claimed rise from {a:g} to {b:g} is not a rise")
            if last_fall > last_rise and b >= a:
                issues.append(f"Claimed decrease from {a:g} to {b:g} is not a decrease")
    return list(dict.fromkeys(issues))


def apply_numeric_audit(validation: dict, proposal: dict, facts: dict) -> dict:
    """Require repair/abstention for provably wrong numerical prose, not auto-normal."""
    result = dict(validation)
    issues = audit_numeric_prose(proposal.get("explanation", ""), facts)
    result["e9_numeric_claim_issues"] = issues
    if issues and result.get("evidence_status") == "grounded":
        result["evidence_status"] = "unsupported_numeric_claim"
        result["verified_status"] = "unknown"
    return result
