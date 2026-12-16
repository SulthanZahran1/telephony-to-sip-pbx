"""Lab 02: SIP Registrar, Multi-Contact TTL Location Store, and RFC 2617/7616 Digest Auth.

Standard-library-only implementation covering:
- RFC 2617 (MD5) & RFC 7616 (SHA-256) HTTP Digest Authentication:
  HA1, HA2, qop=auth, nonce/nc/cnonce verification, constant-time compare,
  stale nonce handling (stale=true), and strict nc anti-replay protection
- RFC 3261 Section 10 SIP Registrar & Multi-Contact TTL Location Store:
  REGISTER -> 401 Unauthorized -> authenticated REGISTER -> 200 OK,
  Min-Expires (423 Interval Too Brief), Contact: * wildcard deregistration,
  Expires: 0 removal, expired-binding cleanup, and q-value parallel forking lookup.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import hmac
import re


SUPPORTED_ALGORITHMS = {"MD5": hashlib.md5, "SHA-256": hashlib.sha256}


def _digest_hex(algorithm: str, data: str) -> str:
    algo = algorithm.upper()
    if algo not in SUPPORTED_ALGORITHMS:
        raise ValueError(f"Unsupported Digest algorithm: {algorithm!r}")
    return SUPPORTED_ALGORITHMS[algo](data.encode("utf-8")).hexdigest()


def compute_ha1(
    username: str, realm: str, password: str, algorithm: str = "SHA-256"
) -> str:
    """HA1 = H(username:realm:password) per RFC 2617 / RFC 7616."""
    return _digest_hex(algorithm, f"{username}:{realm}:{password}")


def compute_ha2(
    method: str, digest_uri: str, algorithm: str = "SHA-256"
) -> str:
    """HA2 = H(method:digest-uri) for qop=auth (or unspecified qop)."""
    return _digest_hex(algorithm, f"{method.upper()}:{digest_uri}")


def compute_digest_response(
    ha1: str,
    nonce: str,
    ha2: str,
    qop: str | None = "auth",
    nc: str | None = None,
    cnonce: str | None = None,
    algorithm: str = "SHA-256",
) -> str:
    """Compute Digest response hash with qop=auth or legacy RFC 2069 mode."""
    if qop:
        if qop != "auth":
            raise ValueError(f"Unsupported qop: {qop!r}")
        if not nc or not cnonce:
            raise ValueError("qop=auth requires both nc and cnonce")
        material = f"{ha1}:{nonce}:{nc}:{cnonce}:{qop}:{ha2}"
    else:
        material = f"{ha1}:{nonce}:{ha2}"
    return _digest_hex(algorithm, material)


def parse_digest_header(header_value: str) -> dict[str, str]:
    """Parse WWW-Authenticate or Authorization Digest header key-value pairs."""
    text = header_value.strip()
    if text.lower().startswith("digest "):
        text = text[7:].strip()

    result: dict[str, str] = {}
    pattern = re.compile(r'([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]*)"|([^,\s]+))')
    for match in pattern.finditer(text):
        key = match.group(1).lower()
        val = match.group(2) if match.group(2) is not None else match.group(3)
        result[key] = val
    return result


def format_www_authenticate(
    realm: str,
    nonce: str,
    algorithm: str = "SHA-256",
    qop: str = "auth",
    stale: bool = False,
) -> str:
    parts = [
        f'realm="{realm}"',
        f'nonce="{nonce}"',
        f"algorithm={algorithm.upper()}",
        f'qop="{qop}"',
    ]
    if stale:
        parts.append("stale=true")
    return "Digest " + ", ".join(parts)


def build_authorization_header(
    username: str,
    password: str,
    method: str,
    digest_uri: str,
    challenge_header: str,
    cnonce: str = "0a4f113b",
    nc: int = 1,
) -> str:
    """UAC helper: answer a 401 WWW-Authenticate challenge without sending password."""
    params = parse_digest_header(challenge_header)
    realm = params["realm"]
    nonce = params["nonce"]
    algorithm = params.get("algorithm", "MD5").upper()
    qop_offered = params.get("qop", "")
    qop = "auth" if "auth" in qop_offered.split(",") else None
    nc_hex = f"{nc:08x}"

    ha1 = compute_ha1(username, realm, password, algorithm=algorithm)
    ha2 = compute_ha2(method, digest_uri, algorithm=algorithm)
    response = compute_digest_response(
        ha1=ha1,
        nonce=nonce,
        ha2=ha2,
        qop=qop,
        nc=nc_hex if qop else None,
        cnonce=cnonce if qop else None,
        algorithm=algorithm,
    )

    fields = [
        f'username="{username}"',
        f'realm="{realm}"',
        f'nonce="{nonce}"',
        f'uri="{digest_uri}"',
        f"algorithm={algorithm}",
    ]
    if qop:
        fields.extend([f"qop={qop}", f"nc={nc_hex}", f'cnonce="{cnonce}"'])
    fields.append(f'response="{response}"')
    return "Digest " + ", ".join(fields)


@dataclass
class NonceRecord:
    nonce: str
    issued_at: float
    expires_at: float
    algorithm: str
    last_nc: int = 0


@dataclass(frozen=True)
class AuthCheckResult:
    ok: bool
    status: str  # OK, MISSING, INVALID_CREDENTIALS, STALE_NONCE, REPLAY_DETECTED, BAD_REQUEST
    detail: str
    stale: bool = False


class DigestAuthenticator:
    """Stateful Digest verifier with deterministic nonce issuance, TTL, and nc anti-replay."""

    def __init__(
        self,
        realm: str,
        user_passwords: dict[str, str],
        algorithm: str = "SHA-256",
        nonce_ttl_s: float = 60.0,
        server_secret: str = "pbx-lab02-hmac-secret",
    ) -> None:
        self.realm = realm
        self.algorithm = algorithm.upper()
        if self.algorithm not in SUPPORTED_ALGORITHMS:
            raise ValueError(f"Unsupported algorithm: {self.algorithm}")
        # Store HA1 per user (never plaintext in real registrars; computed for chosen algo)
        self._ha1_store: dict[str, str] = {
            user: compute_ha1(user, realm, pwd, algorithm=self.algorithm)
            for user, pwd in user_passwords.items()
        }
        self.nonce_ttl_s = nonce_ttl_s
        self._server_secret = server_secret
        self._nonce_seq = 0
        self._nonces: dict[str, NonceRecord] = {}

    def issue_challenge(self, now: float, stale: bool = False) -> str:
        self._nonce_seq += 1
        raw_tag = f"{self._nonce_seq}:{now:.3f}:{self.realm}".encode("utf-8")
        nonce = hmac.new(
            self._server_secret.encode("utf-8"), raw_tag, hashlib.sha256
        ).hexdigest()[:32]
        self._nonces[nonce] = NonceRecord(
            nonce=nonce,
            issued_at=now,
            expires_at=now + self.nonce_ttl_s,
            algorithm=self.algorithm,
            last_nc=0,
        )
        return format_www_authenticate(
            realm=self.realm,
            nonce=nonce,
            algorithm=self.algorithm,
            qop="auth",
            stale=stale,
        )

    def verify(
        self,
        auth_header: str | None,
        method: str,
        now: float,
    ) -> AuthCheckResult:
        if not auth_header:
            return AuthCheckResult(False, "MISSING", "No Authorization header provided")

        params = parse_digest_header(auth_header)
        username = params.get("username")
        realm = params.get("realm")
        nonce = params.get("nonce")
        uri = params.get("uri")
        response = params.get("response")
        qop = params.get("qop")
        nc_raw = params.get("nc")
        cnonce = params.get("cnonce")
        algorithm = params.get("algorithm", self.algorithm).upper()

        if not all([username, realm, nonce, uri, response]):
            return AuthCheckResult(False, "BAD_REQUEST", "Missing required Digest parameters")
        assert username and realm and nonce and uri and response

        if realm != self.realm or algorithm != self.algorithm:
            return AuthCheckResult(
                False, "INVALID_CREDENTIALS", "Realm or algorithm mismatch"
            )

        record = self._nonces.get(nonce)
        if record is None:
            return AuthCheckResult(False, "STALE_NONCE", "Unknown nonce", stale=True)

        # Validate password hash first so expired nonces with wrong credentials do not
        # accidentally get told stale=true (RFC 7616 Section 3.3 best practice)
        ha1 = self._ha1_store.get(username)
        if ha1 is None:
            return AuthCheckResult(False, "INVALID_CREDENTIALS", "Authentication failed")

        if qop != "auth" or not nc_raw or not cnonce:
            return AuthCheckResult(
                False, "BAD_REQUEST", "qop=auth, nc, and cnonce are required"
            )

        try:
            nc_int = int(nc_raw, 16)
        except ValueError:
            return AuthCheckResult(False, "BAD_REQUEST", "Invalid hex nc value")

        ha2 = compute_ha2(method, uri, algorithm=algorithm)
        expected = compute_digest_response(
            ha1=ha1,
            nonce=nonce,
            ha2=ha2,
            qop=qop,
            nc=nc_raw,
            cnonce=cnonce,
            algorithm=algorithm,
        )
        if not hmac.compare_digest(expected, response):
            return AuthCheckResult(False, "INVALID_CREDENTIALS", "Digest response mismatch")

        # Valid credentials — now check TTL staleness and nc replay
        if now > record.expires_at:
            return AuthCheckResult(
                False,
                "STALE_NONCE",
                f"Nonce expired at t={record.expires_at:.1f}s (now={now:.1f}s)",
                stale=True,
            )

        if nc_int <= record.last_nc:
            return AuthCheckResult(
                False,
                "REPLAY_DETECTED",
                f"Nonce count nc={nc_int} <= last seen {record.last_nc} (replay blocked)",
                stale=False,
            )

        record.last_nc = nc_int
        return AuthCheckResult(True, "OK", f"Digest verified for {username} ({algorithm})")


@dataclass
class ContactBinding:
    aor: str
    contact_uri: str
    received_ip: str
    received_port: int
    expires_at: float
    call_id: str
    cseq: int
    q_value: float = 1.0
    user_agent: str = "SIP-UA/1.0"

    def remaining_ttl(self, now: float) -> int:
        return max(0, int(round(self.expires_at - now)))


class LocationStore:
    """Multi-contact TTL Location Store supporting parallel & sequential forking."""

    def __init__(self) -> None:
        self._bindings: dict[str, dict[str, ContactBinding]] = {}

    def upsert(
        self,
        aor: str,
        contact_uri: str,
        received_ip: str,
        received_port: int,
        ttl_s: int,
        now: float,
        call_id: str,
        cseq: int,
        q_value: float = 1.0,
        user_agent: str = "SIP-UA/1.0",
    ) -> None:
        self.purge_expired(now)
        table = self._bindings.setdefault(aor, {})
        existing = table.get(contact_uri)
        if existing and existing.call_id == call_id and cseq <= existing.cseq:
            raise ValueError(
                f"Out-of-order REGISTER CSeq {cseq} <= {existing.cseq} for Call-ID {call_id}"
            )
        if ttl_s <= 0:
            table.pop(contact_uri, None)
            if not table:
                self._bindings.pop(aor, None)
            return

        table[contact_uri] = ContactBinding(
            aor=aor,
            contact_uri=contact_uri,
            received_ip=received_ip,
            received_port=received_port,
            expires_at=now + ttl_s,
            call_id=call_id,
            cseq=cseq,
            q_value=max(0.0, min(1.0, q_value)),
            user_agent=user_agent,
        )

    def remove_all(self, aor: str) -> int:
        removed = len(self._bindings.get(aor, {}))
        self._bindings.pop(aor, None)
        return removed

    def purge_expired(self, now: float) -> int:
        purged = 0
        for aor in list(self._bindings.keys()):
            table = self._bindings[aor]
            for uri in list(table.keys()):
                if table[uri].expires_at <= now:
                    del table[uri]
                    purged += 1
            if not table:
                del self._bindings[aor]
        return purged

    def lookup(self, aor: str, now: float) -> list[ContactBinding]:
        self.purge_expired(now)
        bindings = list(self._bindings.get(aor, {}).values())
        return sorted(bindings, key=lambda b: (-b.q_value, b.contact_uri))

    def lookup_fork_groups(self, aor: str, now: float) -> list[list[ContactBinding]]:
        """Group active contacts by descending q-value (same q = parallel fork wave)."""
        ordered = self.lookup(aor, now)
        groups: list[list[ContactBinding]] = []
        for binding in ordered:
            if not groups or abs(groups[-1][0].q_value - binding.q_value) > 1e-6:
                groups.append([binding])
            else:
                groups[-1].append(binding)
        return groups


@dataclass
class RegisterRequest:
    aor: str
    request_uri: str
    contact: str | None  # Contact URI or "*" or None (fetch bindings query)
    expires: int | None
    call_id: str
    cseq: int
    source_ip: str
    source_port: int
    q_value: float = 1.0
    user_agent: str = "SIP-Phone/1.0"
    authorization: str | None = None


@dataclass
class RegisterResponse:
    status_code: int
    reason: str
    www_authenticate: str | None = None
    min_expires: int | None = None
    contacts: list[ContactBinding] = field(default_factory=list)
    auth_status: str = "OK"
    detail: str = ""


class SipRegistrar:
    """RFC 3261 Section 10 SIP Registrar backed by DigestAuthenticator & LocationStore."""

    def __init__(
        self,
        realm: str,
        user_passwords: dict[str, str],
        algorithm: str = "SHA-256",
        min_expires: int = 60,
        default_expires: int = 3600,
        max_expires: int = 7200,
        nonce_ttl_s: float = 60.0,
    ) -> None:
        self.realm = realm
        self.min_expires = min_expires
        self.default_expires = default_expires
        self.max_expires = max_expires
        self.auth = DigestAuthenticator(
            realm=realm,
            user_passwords=user_passwords,
            algorithm=algorithm,
            nonce_ttl_s=nonce_ttl_s,
        )
        self.location_store = LocationStore()

    def handle_register(self, req: RegisterRequest, now: float) -> RegisterResponse:
        check = self.auth.verify(req.authorization, method="REGISTER", now=now)
        if not check.ok:
            if check.status == "BAD_REQUEST":
                return RegisterResponse(
                    status_code=400,
                    reason="Bad Request",
                    auth_status=check.status,
                    detail=check.detail,
                )
            challenge = self.auth.issue_challenge(now=now, stale=check.stale)
            return RegisterResponse(
                status_code=401,
                reason="Unauthorized",
                www_authenticate=challenge,
                auth_status=check.status,
                detail=check.detail,
            )

        # Authenticated REGISTER: check binding query (no Contact)
        if req.contact is None:
            active = self.location_store.lookup(req.aor, now=now)
            return RegisterResponse(
                status_code=200,
                reason="OK",
                contacts=active,
                auth_status="OK",
                detail="Fetched active Contact bindings",
            )

        # Wildcard deregistration: Contact: * MUST have Expires: 0 (RFC 3261 Sec 10.2.2)
        if req.contact.strip() == "*":
            if req.expires != 0:
                return RegisterResponse(
                    status_code=400,
                    reason="Bad Request",
                    auth_status="OK",
                    detail="Contact: * is only valid with Expires: 0",
                )
            removed = self.location_store.remove_all(req.aor)
            return RegisterResponse(
                status_code=200,
                reason="OK",
                contacts=[],
                auth_status="OK",
                detail=f"Removed all {removed} binding(s) for {req.aor}",
            )

        ttl = self.default_expires if req.expires is None else req.expires
        if ttl < 0:
            return RegisterResponse(
                status_code=400,
                reason="Bad Request",
                auth_status="OK",
                detail="Expires cannot be negative",
            )
        if 0 < ttl < self.min_expires:
            return RegisterResponse(
                status_code=423,
                reason="Interval Too Brief",
                min_expires=self.min_expires,
                auth_status="OK",
                detail=f"Requested Expires={ttl}s < Min-Expires={self.min_expires}s",
            )
        ttl = min(ttl, self.max_expires)

        try:
            self.location_store.upsert(
                aor=req.aor,
                contact_uri=req.contact,
                received_ip=req.source_ip,
                received_port=req.source_port,
                ttl_s=ttl,
                now=now,
                call_id=req.call_id,
                cseq=req.cseq,
                q_value=req.q_value,
                user_agent=req.user_agent,
            )
        except ValueError as exc:
            return RegisterResponse(
                status_code=500,
                reason="Internal Server Error",
                auth_status="OK",
                detail=str(exc),
            )

        active = self.location_store.lookup(req.aor, now=now)
        action = "Deregistered contact" if ttl == 0 else f"Registered binding (TTL={ttl}s)"
        return RegisterResponse(
            status_code=200,
            reason="OK",
            contacts=active,
            auth_status="OK",
            detail=action,
        )
