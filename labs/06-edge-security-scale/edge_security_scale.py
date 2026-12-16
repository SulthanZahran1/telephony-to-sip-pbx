"""Lab 06: Edge SBC Hardening, STIR/SHAKEN, RFC 3263 DNS SRV, Dispatcher Drain & HEP3.

Standard-library-only implementation covering Act IV (Modules 6 & 7):
- Kamailio-style `pike` sliding-window flood rate-limiter blocking SIPVicious bursts
  and scanner User-Agents
- Outbound toll-fraud guard enforcing E.164 geo-allowlists, premium-rate blocks,
  and per-account concurrency & spend-rate caps
- ITU-T E.164 normalizer + RFC 8224/8225 STIR/SHAKEN PASSporT signer/verifier
  (stdlib HMAC-SHA256 stand-in for ES256 X.509) & Attestation A/B/C policy engine
- RFC 3263 / RFC 2782 DNS SRV priority/weight resolver + B2BUA `dispatcher` pool
  supporting health-probe failover and zero-drop graceful drain during node upgrades
- HEP3-style structured event collector correlating Leg A & Leg B via `X-CID`
  across Edge Proxy, RTPEngine, and B2BUA into one unified call trace.
"""

from __future__ import annotations

import base64
from collections import deque
from dataclasses import dataclass, field
import hashlib
import hmac
import json
import random
import re


# ---------------------------------------------------------------------------
# 1. Kamailio-Style `pike` Sliding-Window Flood Limiter + Toll-Fraud Guard
# ---------------------------------------------------------------------------

BLOCKED_SCANNER_PATTERNS = ("friendly-scanner", "sipvicious", "sipcli", "sundayddr", "pplsip")


@dataclass(frozen=True)
class PikeDecision:
    allowed: bool
    reason: str
    banned_until: float | None = None


class PikeRateLimiter:
    """Sliding-window per-source-IP SIP flood limiter modeled after Kamailio `pike`."""

    def __init__(
        self,
        window_seconds: float = 2.0,
        max_requests: int = 10,
        ban_seconds: float = 60.0,
        block_known_scanners: bool = True,
    ) -> None:
        self.window_seconds = window_seconds
        self.max_requests = max_requests
        self.ban_seconds = ban_seconds
        self.block_known_scanners = block_known_scanners
        self._windows: dict[str, deque[float]] = {}
        self._banned_until: dict[str, float] = {}
        self.blocked_count: int = 0

    def check(
        self, src_ip: str, now: float, user_agent: str = ""
    ) -> PikeDecision:
        if self.block_known_scanners:
            ua_low = user_agent.lower()
            for sig in BLOCKED_SCANNER_PATTERNS:
                if sig in ua_low:
                    self._banned_until[src_ip] = max(
                        self._banned_until.get(src_ip, 0.0), now + self.ban_seconds
                    )
                    self.blocked_count += 1
                    return PikeDecision(
                        False,
                        f"Blocked scanner signature '{sig}' in User-Agent",
                        self._banned_until[src_ip],
                    )

        ban_exp = self._banned_until.get(src_ip)
        if ban_exp is not None and now < ban_exp:
            self.blocked_count += 1
            return PikeDecision(False, f"IP {src_ip} is actively pike-banned", ban_exp)

        dq = self._windows.setdefault(src_ip, deque())
        cutoff = now - self.window_seconds
        while dq and dq[0] <= cutoff:
            dq.popleft()
        dq.append(now)

        if len(dq) > self.max_requests:
            ban_until = now + self.ban_seconds
            self._banned_until[src_ip] = ban_until
            self.blocked_count += 1
            return PikeDecision(
                False,
                f"Flood threshold exceeded ({len(dq)} reqs in {self.window_seconds}s > {self.max_requests})",
                ban_until,
            )
        return PikeDecision(True, "Allowed")


@dataclass(frozen=True)
class FraudDecision:
    allowed: bool
    sip_status: int
    reason: str


class TollFraudGuard:
    """Outbound PSTN geo-blocking, premium-rate prefix blocking, and concurrency guard."""

    def __init__(
        self,
        allowed_prefixes: tuple[str, ...] = ("+1", "+62", "+44"),
        blocked_premium_prefixes: tuple[str, ...] = ("+1900", "+1976", "+881", "+882", "+252"),
        max_concurrent_per_account: int = 2,
    ) -> None:
        self.allowed_prefixes = allowed_prefixes
        self.blocked_premium_prefixes = blocked_premium_prefixes
        self.max_concurrent_per_account = max_concurrent_per_account
        self._active_calls: dict[str, set[str]] = {}

    def authorize_outbound(
        self, account_id: str, call_id: str, dest_e164: str
    ) -> FraudDecision:
        for bad in self.blocked_premium_prefixes:
            if dest_e164.startswith(bad):
                return FraudDecision(
                    False, 403, f"Blocked premium/high-risk prefix {bad} ({dest_e164})"
                )

        if not any(dest_e164.startswith(ok) for ok in self.allowed_prefixes):
            return FraudDecision(
                False,
                403,
                f"Destination {dest_e164} outside account geo-allowlist {self.allowed_prefixes}",
            )

        active = self._active_calls.setdefault(account_id, set())
        if len(active) >= self.max_concurrent_per_account and call_id not in active:
            return FraudDecision(
                False,
                503,
                f"Account {account_id} concurrency cap reached ({len(active)}/{self.max_concurrent_per_account})",
            )

        active.add(call_id)
        return FraudDecision(True, 200, f"Authorized outbound call to {dest_e164}")

    def release_call(self, account_id: str, call_id: str) -> None:
        active = self._active_calls.get(account_id)
        if active is not None:
            active.discard(call_id)


# ---------------------------------------------------------------------------
# 2. E.164 Normalizer + STIR/SHAKEN PASSporT Verification & Attestation Policy
# ---------------------------------------------------------------------------


def normalize_e164(raw_number: str, default_country_code: str = "1") -> str:
    """Normalize local, 00-prefixed, or formatted phone strings into strict ITU-T E.164."""
    cleaned = re.sub(r"[\s().-]", "", raw_number.strip())
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    elif cleaned.startswith("+"):
        pass
    elif cleaned.startswith("0"):
        # National trunk prefix (e.g. Indonesian 0812... -> +62812...)
        cleaned = f"+{default_country_code}{cleaned[1:]}"
    else:
        cleaned = f"+{default_country_code}{cleaned}"

    if not re.match(r"^\+[1-9][0-9]{6,14}$", cleaned):
        raise ValueError(f"Invalid E.164 phone number: {raw_number!r} -> {cleaned!r}")
    return cleaned


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    pad = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + pad)


def sign_passport_token(
    orig_tn: str,
    dest_tn: str,
    attestation: str,
    iat: int,
    origid: str,
    signing_key: str,
    cert_url: str = "https://sti-ca.example/cert-01.pem",
) -> str:
    """Create a deterministic RFC 8225 PASSporT JWT (HMAC-SHA256 stdlib stand-in for ES256)."""
    attest = attestation.upper()
    if attest not in ("A", "B", "C"):
        raise ValueError(f"STIR/SHAKEN attestation must be A, B, or C; got {attest!r}")
    header = {"alg": "HS256", "ppt": "shaken", "typ": "passport", "x5u": cert_url}
    payload = {
        "attest": attest,
        "dest": {"tn": [dest_tn]},
        "iat": iat,
        "orig": {"tn": orig_tn},
        "origid": origid,
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(signing_key.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


@dataclass(frozen=True)
class StirShakenResult:
    signature_valid: bool
    attestation: str | None
    verstat: str  # TN-Validation-Passed, TN-Validation-Failed, No-TN-Validation
    policy_action: str  # ALLOW_VERIFIED, ALLOW_WITH_WARNING, ROUTE_TO_SPAM_CHECK, REJECT
    reason: str


def verify_stir_shaken(
    passport_token: str | None,
    expected_orig_tn: str,
    expected_dest_tn: str,
    now_epoch: int,
    trusted_keys: dict[str, str],
    max_age_s: int = 60,
) -> StirShakenResult:
    """Verify PASSporT signature, freshness, TN match, and apply A/B/C attestation policy."""
    if not passport_token:
        return StirShakenResult(
            False, None, "No-TN-Validation", "ROUTE_TO_SPAM_CHECK", "Missing SIP Identity header"
        )

    parts = passport_token.split(".")
    if len(parts) != 3:
        return StirShakenResult(
            False, None, "TN-Validation-Failed", "REJECT", "Malformed PASSporT JWT structure"
        )

    h_b64, p_b64, sig_b64 = parts
    try:
        header = json.loads(_b64url_decode(h_b64).decode("utf-8"))
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
    except Exception:
        return StirShakenResult(
            False, None, "TN-Validation-Failed", "REJECT", "Unreadable PASSporT JSON payload"
        )

    cert_url = header.get("x5u", "")
    key = trusted_keys.get(cert_url)
    if key is None:
        return StirShakenResult(
            False, None, "TN-Validation-Failed", "REJECT", f"Untrusted STI-CA cert URL: {cert_url}"
        )

    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    expected_sig = _b64url_encode(
        hmac.new(key.encode("utf-8"), signing_input, hashlib.sha256).digest()
    )
    if not hmac.compare_digest(expected_sig, sig_b64):
        return StirShakenResult(
            False, None, "TN-Validation-Failed", "REJECT", "PASSporT signature verification failed (tampered)"
        )

    iat = int(payload.get("iat", 0))
    if abs(now_epoch - iat) > max_age_s:
        return StirShakenResult(
            False, None, "TN-Validation-Failed", "REJECT", f"PASSporT iat={iat} stale vs now={now_epoch}"
        )

    orig_tn = payload.get("orig", {}).get("tn")
    dest_tns = payload.get("dest", {}).get("tn", [])
    if orig_tn != expected_orig_tn or expected_dest_tn not in dest_tns:
        return StirShakenResult(
            False,
            payload.get("attest"),
            "TN-Validation-Failed",
            "REJECT",
            f"Caller/Callee mismatch (signed orig={orig_tn} vs SIP {expected_orig_tn})",
        )

    attest = str(payload.get("attest", "")).upper()
    if attest == "A":
        return StirShakenResult(
            True, "A", "TN-Validation-Passed", "ALLOW_VERIFIED",
            "Full Attestation (A): carrier owns customer & authorized TN",
        )
    if attest == "B":
        return StirShakenResult(
            True, "B", "TN-Validation-Passed", "ALLOW_WITH_WARNING",
            "Partial Attestation (B): known customer, TN ownership unverified",
        )
    if attest == "C":
        return StirShakenResult(
            True, "C", "TN-Validation-Passed", "ROUTE_TO_SPAM_CHECK",
            "Gateway Attestation (C): international/unverified origination",
        )
    return StirShakenResult(
        False, None, "TN-Validation-Failed", "REJECT", f"Invalid attestation level {attest!r}"
    )


# ---------------------------------------------------------------------------
# 3. RFC 3263 DNS SRV Priority/Weight Resolver + B2BUA Dispatcher Graceful Drain
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class DnsSrvRecord:
    target: str
    port: int
    priority: int
    weight: int
    healthy: bool = True


def resolve_dns_srv(
    records: list[DnsSrvRecord], seed: int | None = None
) -> list[DnsSrvRecord]:
    """Order healthy SRV targets per RFC 2782 / RFC 3263 (lowest priority, weighted shuffle)."""
    rng = random.Random(seed)
    healthy = [r for r in records if r.healthy]
    by_priority: dict[int, list[DnsSrvRecord]] = {}
    for rec in healthy:
        by_priority.setdefault(rec.priority, []).append(rec)

    ordered: list[DnsSrvRecord] = []
    for prio in sorted(by_priority.keys()):
        bucket = list(by_priority[prio])
        while bucket:
            total_weight = sum(max(0, r.weight) for r in bucket)
            if total_weight == 0:
                chosen = bucket.pop(0)
            else:
                # RFC 2782 weighted random selection without replacement
                pick = rng.uniform(0, total_weight)
                acc = 0.0
                chosen_idx = len(bucket) - 1
                for idx, rec in enumerate(bucket):
                    acc += max(0, rec.weight)
                    if pick <= acc:
                        chosen_idx = idx
                        break
                chosen = bucket.pop(chosen_idx)
            ordered.append(chosen)
    return ordered


@dataclass
class B2buaNode:
    node_id: str
    address: str
    weight: int = 1
    state: str = "ACTIVE"  # ACTIVE, DRAINING, PROBED_DOWN
    active_calls: set[str] = field(default_factory=set)
    total_served: int = 0


class DispatcherPool:
    """Kamailio `dispatcher`-style B2BUA pool with probe failover and zero-drop graceful drain."""

    def __init__(self, nodes: list[B2buaNode]) -> None:
        self.nodes: dict[str, B2buaNode] = {n.node_id: n for n in nodes}
        self._call_to_node: dict[str, str] = {}
        self.dropped_calls: int = 0

    def dispatch_new_call(self, call_id: str) -> B2buaNode:
        """Select the least-loaded ACTIVE node (weighted) for a new INVITE."""
        active_nodes = [n for n in self.nodes.values() if n.state == "ACTIVE"]
        if not active_nodes:
            raise RuntimeError("503 Service Unavailable: no ACTIVE B2BUA nodes available")
        # Pick node with lowest (active_calls / weight), tie-breaking deterministically by node_id
        chosen = min(
            active_nodes,
            key=lambda n: (len(n.active_calls) / max(1, n.weight), n.total_served, n.node_id),
        )
        chosen.active_calls.add(call_id)
        chosen.total_served += 1
        self._call_to_node[call_id] = chosen.node_id
        return chosen

    def end_call(self, call_id: str) -> str | None:
        node_id = self._call_to_node.pop(call_id, None)
        if node_id is not None:
            self.nodes[node_id].active_calls.discard(call_id)
        return node_id

    def begin_graceful_drain(self, node_id: str) -> int:
        """Stop sending NEW calls to node_id while letting existing active calls finish cleanly."""
        node = self.nodes[node_id]
        node.state = "DRAINING"
        return len(node.active_calls)

    def is_ready_for_shutdown(self, node_id: str) -> bool:
        node = self.nodes[node_id]
        return node.state == "DRAINING" and len(node.active_calls) == 0

    def mark_node_crash(self, node_id: str) -> int:
        """Hard crash drops all in-flight calls on that node (contrasts with graceful drain)."""
        node = self.nodes[node_id]
        node.state = "PROBED_DOWN"
        lost = len(node.active_calls)
        for cid in list(node.active_calls):
            self._call_to_node.pop(cid, None)
        node.active_calls.clear()
        self.dropped_calls += lost
        return lost

    def mark_node_active(self, node_id: str) -> None:
        self.nodes[node_id].state = "ACTIVE"


# ---------------------------------------------------------------------------
# 4. HEP3-Style Structured Event Collector & X-CID Cross-Leg Correlator
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class HepEvent:
    timestamp_s: float
    capture_node: str     # e.g. "kamailio-edge-1", "rtpengine-1", "freeswitch-2"
    protocol: str         # "SIP" or "RTCP"
    src: str
    dst: str
    call_id: str
    x_cid: str | None     # Leg A Call-ID injected by B2BUA for HOMER/HEP correlation
    summary: str
    mos: float | None = None


class HepCollector:
    """HOMER/HEP3 collector stitching Edge Proxy, RTPEngine, Leg A & Leg B via X-CID."""

    def __init__(self) -> None:
        self.events: list[HepEvent] = []

    def ingest(self, event: HepEvent) -> None:
        self.events.append(event)

    def correlate_call(self, root_call_id: str) -> list[HepEvent]:
        """Return chronological trace across all legs linked by call_id or X-CID."""
        related_cids = {root_call_id}
        changed = True
        while changed:
            changed = False
            for ev in self.events:
                if ev.call_id in related_cids and ev.x_cid and ev.x_cid not in related_cids:
                    related_cids.add(ev.x_cid)
                    changed = True
                if ev.x_cid in related_cids and ev.call_id not in related_cids:
                    related_cids.add(ev.call_id)
                    changed = True

        matched = [
            ev for ev in self.events if ev.call_id in related_cids or ev.x_cid in related_cids
        ]
        return sorted(matched, key=lambda e: e.timestamp_s)
