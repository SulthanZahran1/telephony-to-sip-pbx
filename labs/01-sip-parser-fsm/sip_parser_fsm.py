"""Lab 01: RFC 3261 SIP Message Parser, Routing Solver, and Transaction Timer FSM.

Standard-library-only implementation covering:
- RFC 3261 request & response parsing and serialization (order-preserving headers,
  multi-Via, multi-Record-Route, compact header forms, SDP body, exact Content-Length)
- Transaction key (top Via branch z9hG4bK... + CSeq method) vs Dialog key
  (Call-ID + From tag + To tag) extraction
- Routing solver: responses via Via (with received/rport), 2xx ACK & in-dialog
  requests via Route set (loose/strict routing) or Contact URI
- Deterministic RFC 3261 UDP timer FSM: Timer A (0.5s, 1s, 2s, 4s, 8s, 16s),
  Timer B (32s), Timer G / UAS 2xx retransmissions (capped at T2=4s), Timer H (32s),
  reproducing the classic 32-second call drop when Contact is unreachable.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import re
from typing import Iterable


CRLF = "\r\n"
RFC3261_BRANCH_MAGIC = "z9hG4bK"

# RFC 3261 Section 20 compact header forms
COMPACT_HEADERS: dict[str, str] = {
    "v": "Via",
    "f": "From",
    "t": "To",
    "i": "Call-ID",
    "m": "Contact",
    "l": "Content-Length",
    "c": "Content-Type",
    "s": "Subject",
    "k": "Supported",
    "e": "Content-Encoding",
}

CANONICAL_HEADER_NAMES: dict[str, str] = {
    "via": "Via",
    "from": "From",
    "to": "To",
    "call-id": "Call-ID",
    "cseq": "CSeq",
    "contact": "Contact",
    "record-route": "Record-Route",
    "route": "Route",
    "max-forwards": "Max-Forwards",
    "content-type": "Content-Type",
    "content-length": "Content-Length",
    "user-agent": "User-Agent",
    "allow": "Allow",
    "supported": "Supported",
    "expires": "Expires",
    "reason": "Reason",
}


def canonical_header_name(name: str) -> str:
    """Expand RFC 3261 compact forms and normalize well-known header casing."""
    stripped = name.strip()
    lower = stripped.lower()
    if lower in COMPACT_HEADERS:
        return COMPACT_HEADERS[lower]
    return CANONICAL_HEADER_NAMES.get(lower, stripped)


@dataclass
class SipUri:
    scheme: str
    user: str | None
    host: str
    port: int | None = None
    params: dict[str, str | None] = field(default_factory=dict)

    @property
    def effective_port(self) -> int:
        if self.port is not None:
            return self.port
        return 5061 if self.scheme.lower() == "sips" else 5060

    @property
    def is_loose_route(self) -> bool:
        return "lr" in self.params

    def format(self) -> str:
        user_part = f"{self.user}@" if self.user else ""
        port_part = f":{self.port}" if self.port is not None else ""
        param_parts = []
        for key, val in self.params.items():
            param_parts.append(f";{key}" if val is None else f";{key}={val}")
        return f"{self.scheme}:{user_part}{self.host}{port_part}{''.join(param_parts)}"


@dataclass
class NameAddr:
    display_name: str | None
    uri: SipUri
    params: dict[str, str | None] = field(default_factory=dict)

    @property
    def tag(self) -> str | None:
        return self.params.get("tag")


@dataclass
class ViaHeader:
    protocol: str
    transport: str
    host: str
    port: int | None
    params: dict[str, str | None] = field(default_factory=dict)
    raw: str = ""

    @property
    def branch(self) -> str | None:
        return self.params.get("branch")

    @property
    def has_rfc3261_cookie(self) -> bool:
        return bool(self.branch and self.branch.startswith(RFC3261_BRANCH_MAGIC))

    @property
    def response_host(self) -> str:
        return self.params.get("received") or self.host

    @property
    def response_port(self) -> int:
        rport = self.params.get("rport")
        if rport is not None and rport.isdigit():
            return int(rport)
        if self.port is not None:
            return self.port
        return 5061 if self.transport.upper() == "TLS" else 5060


@dataclass(frozen=True)
class TransactionKey:
    branch: str
    sent_by: str
    method: str
    rfc3261_compliant: bool


@dataclass(frozen=True)
class DialogKey:
    call_id: str
    from_tag: str
    to_tag: str | None

    @property
    def established(self) -> bool:
        return bool(self.call_id and self.from_tag and self.to_tag)


@dataclass
class SipMessage:
    """RFC 3261 SIP Request or Response preserving exact header order and duplicates."""

    is_request: bool
    method: str | None = None
    request_uri: str | None = None
    status_code: int | None = None
    reason_phrase: str | None = None
    sip_version: str = "SIP/2.0"
    headers: list[tuple[str, str]] = field(default_factory=list)
    body: str = ""

    @classmethod
    def request(
        cls,
        method: str,
        request_uri: str,
        headers: Iterable[tuple[str, str]] = (),
        body: str = "",
    ) -> "SipMessage":
        return cls(
            is_request=True,
            method=method.upper(),
            request_uri=request_uri,
            headers=[(canonical_header_name(k), v.strip()) for k, v in headers],
            body=body,
        )

    @classmethod
    def response(
        cls,
        status_code: int,
        reason_phrase: str,
        headers: Iterable[tuple[str, str]] = (),
        body: str = "",
    ) -> "SipMessage":
        return cls(
            is_request=False,
            status_code=status_code,
            reason_phrase=reason_phrase,
            headers=[(canonical_header_name(k), v.strip()) for k, v in headers],
            body=body,
        )

    def get_headers(self, name: str) -> list[str]:
        target = canonical_header_name(name).lower()
        return [v for k, v in self.headers if canonical_header_name(k).lower() == target]

    def get_header(self, name: str) -> str | None:
        values = self.get_headers(name)
        return values[0] if values else None

    def add_header(self, name: str, value: str) -> None:
        self.headers.append((canonical_header_name(name), value.strip()))

    def prepend_header(self, name: str, value: str) -> None:
        self.headers.insert(0, (canonical_header_name(name), value.strip()))

    def set_header(self, name: str, value: str) -> None:
        canonical = canonical_header_name(name)
        target = canonical.lower()
        replaced = False
        new_headers: list[tuple[str, str]] = []
        for k, v in self.headers:
            if canonical_header_name(k).lower() == target:
                if not replaced:
                    new_headers.append((canonical, value.strip()))
                    replaced = True
            else:
                new_headers.append((k, v))
        if not replaced:
            new_headers.append((canonical, value.strip()))
        self.headers = new_headers

    def remove_header(self, name: str) -> None:
        target = canonical_header_name(name).lower()
        self.headers = [
            (k, v) for k, v in self.headers if canonical_header_name(k).lower() != target
        ]

    @property
    def start_line(self) -> str:
        if self.is_request:
            return f"{self.method} {self.request_uri} {self.sip_version}"
        return f"{self.sip_version} {self.status_code} {self.reason_phrase}"


def _parse_params(param_str: str) -> dict[str, str | None]:
    params: dict[str, str | None] = {}
    if not param_str:
        return params
    for chunk in param_str.split(";"):
        chunk = chunk.strip()
        if not chunk:
            continue
        if "=" in chunk:
            k, v = chunk.split("=", 1)
            params[k.strip().lower()] = v.strip().strip('"')
        else:
            params[chunk.lower()] = None
    return params


def parse_sip_uri(raw_uri: str) -> SipUri:
    """Parse a sip: or sips: URI including host, optional port, and URI parameters."""
    text = raw_uri.strip()
    if text.startswith("<") and text.endswith(">"):
        text = text[1:-1].strip()
    m = re.match(r"^(sips?):(.*)$", text, flags=re.IGNORECASE)
    if not m:
        raise ValueError(f"Invalid SIP URI: {raw_uri!r}")
    scheme = m.group(1).lower()
    rest = m.group(2)

    # Split URI headers (?...) if present, ignore for transport routing
    rest = rest.split("?", 1)[0]
    parts = rest.split(";", 1)
    authority = parts[0]
    param_str = parts[1] if len(parts) > 1 else ""

    if "@" in authority:
        user, hostport = authority.split("@", 1)
    else:
        user, hostport = None, authority

    port: int | None = None
    if hostport.startswith("["):
        # IPv6 literal [::1]:5060
        m_v6 = re.match(r"^(\[[^\]]+\])(?::(\d+))?$", hostport)
        if not m_v6:
            raise ValueError(f"Invalid IPv6 hostport in SIP URI: {raw_uri!r}")
        host = m_v6.group(1)
        port = int(m_v6.group(2)) if m_v6.group(2) else None
    elif ":" in hostport:
        host, port_s = hostport.rsplit(":", 1)
        port = int(port_s)
    else:
        host = hostport

    if not host:
        raise ValueError(f"Missing host in SIP URI: {raw_uri!r}")
    return SipUri(
        scheme=scheme,
        user=user,
        host=host,
        port=port,
        params=_parse_params(param_str),
    )


def parse_name_addr(value: str) -> NameAddr:
    """Parse a From / To / Contact / Record-Route / Route header value."""
    text = value.strip()
    lt = text.find("<")
    gt = text.find(">")
    if lt != -1 and gt != -1 and gt > lt:
        display = text[:lt].strip().strip('"') or None
        uri = parse_sip_uri(text[lt + 1 : gt])
        param_str = text[gt + 1 :].strip()
        return NameAddr(display_name=display, uri=uri, params=_parse_params(param_str))

    # Bare URI form: sip:alice@example.com;tag=123
    # Header params follow the URI; keep URI params minimal when bare.
    if ";" in text:
        uri_part, param_part = text.split(";", 1)
        return NameAddr(
            display_name=None,
            uri=parse_sip_uri(uri_part),
            params=_parse_params(param_part),
        )
    return NameAddr(display_name=None, uri=parse_sip_uri(text), params={})


def parse_via(value: str) -> ViaHeader:
    """Parse a single RFC 3261 Via header entry."""
    text = value.strip()
    parts = text.split(";", 1)
    head = parts[0].strip()
    param_str = parts[1] if len(parts) > 1 else ""

    m = re.match(r"^(SIP/2\.0)/([A-Za-z0-9-]+)\s+([^\s;]+)$", head, flags=re.IGNORECASE)
    if not m:
        raise ValueError(f"Malformed Via header: {value!r}")
    protocol = m.group(1).upper()
    transport = m.group(2).upper()
    sent_by = m.group(3)

    port: int | None = None
    if ":" in sent_by and not sent_by.endswith("]"):
        host, port_s = sent_by.rsplit(":", 1)
        port = int(port_s)
    else:
        host = sent_by

    return ViaHeader(
        protocol=protocol,
        transport=transport,
        host=host,
        port=port,
        params=_parse_params(param_str),
        raw=text,
    )


def parse_cseq(value: str) -> tuple[int, str]:
    parts = value.strip().split()
    if len(parts) != 2 or not parts[0].isdigit():
        raise ValueError(f"Malformed CSeq header: {value!r}")
    return int(parts[0]), parts[1].upper()


def parse_sip(raw: str, strict_content_length: bool = False) -> SipMessage:
    """Parse a raw RFC 3261 SIP message string into a SipMessage."""
    if "\r\n\r\n" in raw:
        head, body = raw.split("\r\n\r\n", 1)
    elif "\n\n" in raw:
        head, body = raw.split("\n\n", 1)
    else:
        head, body = raw, ""

    raw_lines = head.replace("\r\n", "\n").split("\n")
    # Remove any leading keepalive CRLFs
    while raw_lines and not raw_lines[0].strip():
        raw_lines.pop(0)
    if not raw_lines:
        raise ValueError("Empty SIP message")

    start_line = raw_lines[0].strip()
    # Unfold RFC 3261 header continuation lines (lines starting with SP or HTAB)
    unfolded: list[str] = []
    for line in raw_lines[1:]:
        if not line:
            continue
        if line[0] in (" ", "\t") and unfolded:
            unfolded[-1] = f"{unfolded[-1]} {line.strip()}"
        else:
            unfolded.append(line)

    headers: list[tuple[str, str]] = []
    for line in unfolded:
        if ":" not in line:
            raise ValueError(f"Malformed header line (missing ':'): {line!r}")
        name, val = line.split(":", 1)
        headers.append((canonical_header_name(name), val.strip()))

    if start_line.upper().startswith("SIP/"):
        parts = start_line.split(" ", 2)
        if len(parts) < 2 or not parts[1].isdigit():
            raise ValueError(f"Malformed SIP status-line: {start_line!r}")
        msg = SipMessage(
            is_request=False,
            sip_version=parts[0].upper(),
            status_code=int(parts[1]),
            reason_phrase=parts[2].strip() if len(parts) > 2 else "",
            headers=headers,
            body=body,
        )
    else:
        parts = start_line.split(" ")
        if len(parts) != 3 or not parts[2].upper().startswith("SIP/"):
            raise ValueError(f"Malformed SIP request-line: {start_line!r}")
        msg = SipMessage(
            is_request=True,
            method=parts[0].upper(),
            request_uri=parts[1],
            sip_version=parts[2].upper(),
            headers=headers,
            body=body,
        )

    if strict_content_length:
        cl_val = msg.get_header("Content-Length")
        if cl_val is not None:
            expected = int(cl_val)
            actual = len(body.encode("utf-8"))
            if expected != actual:
                raise ValueError(
                    f"Content-Length mismatch: header={expected}, actual={actual}"
                )
    return msg


def serialize_sip(msg: SipMessage, update_content_length: bool = True) -> str:
    """Serialize a SipMessage to wire-ready RFC 3261 format with CRLF endings."""
    body_bytes = msg.body.encode("utf-8")
    headers = list(msg.headers)
    if update_content_length:
        cl_str = str(len(body_bytes))
        found = False
        updated: list[tuple[str, str]] = []
        for k, v in headers:
            if canonical_header_name(k).lower() == "content-length":
                if not found:
                    updated.append(("Content-Length", cl_str))
                    found = True
            else:
                updated.append((k, v))
        if not found:
            updated.append(("Content-Length", cl_str))
        headers = updated

    lines = [msg.start_line]
    for name, value in headers:
        lines.append(f"{name}: {value}")
    return CRLF.join(lines) + CRLF + CRLF + msg.body


def parse_sdp_summary(body: str) -> dict[str, object]:
    """Extract key SDP fields (c=, m=, rtpmap, ptime, direction) for inspection."""
    connection_ip: str | None = None
    media_port: int | None = None
    payload_types: list[int] = []
    rtpmap: dict[int, str] = {}
    ptime: int | None = None
    direction = "sendrecv"

    for raw_line in body.replace("\r\n", "\n").splitlines():
        line = raw_line.strip()
        if line.startswith("c=IN IP4 "):
            connection_ip = line.split()[2]
        elif line.startswith("m=audio "):
            parts = line.split()
            media_port = int(parts[1])
            payload_types = [int(pt) for pt in parts[3:] if pt.isdigit()]
        elif line.startswith("a=rtpmap:"):
            rest = line[len("a=rtpmap:") :]
            pt_s, codec = rest.split(" ", 1)
            rtpmap[int(pt_s)] = codec.strip()
        elif line.startswith("a=ptime:"):
            ptime = int(line.split(":", 1)[1].strip())
        elif line in ("a=sendrecv", "a=sendonly", "a=recvonly", "a=inactive"):
            direction = line[2:]

    return {
        "connection_ip": connection_ip,
        "media_port": media_port,
        "payload_types": payload_types,
        "rtpmap": rtpmap,
        "ptime": ptime,
        "direction": direction,
    }


def _split_multi_header(values: list[str]) -> list[str]:
    """Expand comma-separated SIP multi-headers (Via, Record-Route, Route)."""
    items: list[str] = []
    for value in values:
        buf: list[str] = []
        in_quotes = False
        in_angles = False
        for ch in value:
            if ch == '"':
                in_quotes = not in_quotes
            elif ch == "<" and not in_quotes:
                in_angles = True
            elif ch == ">" and not in_quotes:
                in_angles = False
            if ch == "," and not in_quotes and not in_angles:
                items.append("".join(buf).strip())
                buf = []
            else:
                buf.append(ch)
        if buf:
            items.append("".join(buf).strip())
    return [i for i in items if i]


def extract_transaction_key(
    msg: SipMessage, ack_for_non_2xx: bool = False
) -> TransactionKey:
    """Extract RFC 3261 Section 17.1.3 / 17.2.3 transaction matching key.

    Note:
    - An ACK to a 3xx-6xx error response belongs to the INVITE server transaction
      (same branch, effective matching method = INVITE).
    - An ACK to a 2xx response is a SEPARATE end-to-end transaction with a NEW
      branch parameter and method = ACK.
    """
    vias = _split_multi_header(msg.get_headers("Via"))
    if not vias:
        raise ValueError("SIP message missing Via header")
    top_via = parse_via(vias[0])
    if not top_via.branch:
        raise ValueError("Top Via header missing branch parameter")

    cseq_raw = msg.get_header("CSeq")
    if not cseq_raw:
        raise ValueError("SIP message missing CSeq header")
    _, cseq_method = parse_cseq(cseq_raw)

    if msg.is_request and msg.method == "ACK" and ack_for_non_2xx:
        effective_method = "INVITE"
    else:
        effective_method = msg.method if msg.is_request and msg.method else cseq_method

    sent_by = (
        f"{top_via.host}:{top_via.port}" if top_via.port is not None else top_via.host
    )
    return TransactionKey(
        branch=top_via.branch,
        sent_by=sent_by,
        method=effective_method,
        rfc3261_compliant=top_via.has_rfc3261_cookie,
    )


def extract_dialog_key(msg: SipMessage) -> DialogKey:
    """Extract RFC 3261 Section 12 dialog key (Call-ID, From-tag, To-tag)."""
    call_id = msg.get_header("Call-ID")
    from_raw = msg.get_header("From")
    to_raw = msg.get_header("To")
    if not call_id or not from_raw or not to_raw:
        raise ValueError("SIP message missing Call-ID, From, or To header")

    from_addr = parse_name_addr(from_raw)
    to_addr = parse_name_addr(to_raw)
    if not from_addr.tag:
        raise ValueError("From header missing required tag parameter")
    return DialogKey(call_id=call_id.strip(), from_tag=from_addr.tag, to_tag=to_addr.tag)


@dataclass(frozen=True)
class RouteDecision:
    next_hop_host: str
    next_hop_port: int
    transport: str
    request_uri: str | None
    route_headers: tuple[str, ...]
    mechanism: str


class SipRouteSolver:
    """Implements RFC 3261 response routing (Via) and in-dialog routing (Route/Contact)."""

    @staticmethod
    def route_response(response: SipMessage) -> RouteDecision:
        """Responses ALWAYS follow the topmost Via header (RFC 3261 Section 18.2.2)."""
        vias = _split_multi_header(response.get_headers("Via"))
        if not vias:
            raise ValueError("Response missing Via header")
        top = parse_via(vias[0])
        return RouteDecision(
            next_hop_host=top.response_host,
            next_hop_port=top.response_port,
            transport=top.transport,
            request_uri=None,
            route_headers=(),
            mechanism="Topmost Via (received/rport override if present)",
        )

    @staticmethod
    def build_route_set(msg: SipMessage, for_uac: bool = True) -> list[str]:
        """Build dialog route set from Record-Route headers (RFC 3261 Section 12.1).

        - UAC builds route set from 2xx response Record-Route headers in REVERSE order.
        - UAS builds route set from initial INVITE Record-Route headers in RECEIVED order.
        """
        rr_entries = _split_multi_header(msg.get_headers("Record-Route"))
        return list(reversed(rr_entries)) if for_uac else list(rr_entries)

    @staticmethod
    def route_in_dialog_request(
        remote_contact: str, route_set: list[str]
    ) -> RouteDecision:
        """Compute Request-URI, Route headers, and next hop for 2xx ACK / BYE / re-INVITE.

        RFC 3261 Section 12.2.1.1:
        - Empty route set: send directly to remote Contact URI.
        - Non-empty route set with ';lr' (loose routing): Request-URI stays remote
          Contact, all route_set entries go into Route headers, transport next hop
          is the first Route URI.
        - Non-empty route set without ';lr' (strict routing): Request-URI becomes
          first Route URI and remote Contact is appended to the end of Route list.
        """
        contact_uri = parse_name_addr(remote_contact).uri
        if not route_set:
            transport = (contact_uri.params.get("transport") or "UDP").upper()
            return RouteDecision(
                next_hop_host=contact_uri.host,
                next_hop_port=contact_uri.effective_port,
                transport=transport,
                request_uri=contact_uri.format(),
                route_headers=(),
                mechanism="Direct to remote Contact (empty Route set — no Record-Route)",
            )

        first_route_uri = parse_name_addr(route_set[0]).uri
        transport = (first_route_uri.params.get("transport") or "UDP").upper()
        if first_route_uri.is_loose_route:
            return RouteDecision(
                next_hop_host=first_route_uri.host,
                next_hop_port=first_route_uri.effective_port,
                transport=transport,
                request_uri=contact_uri.format(),
                route_headers=tuple(route_set),
                mechanism="Loose Routing (Request-URI=Contact, next-hop=first Route ;lr)",
            )

        # Strict routing fallback (RFC 3261 Section 12.2.1.1)
        strict_routes = tuple(route_set[1:] + [f"<{contact_uri.format()}>"])
        return RouteDecision(
            next_hop_host=first_route_uri.host,
            next_hop_port=first_route_uri.effective_port,
            transport=transport,
            request_uri=first_route_uri.format(),
            route_headers=strict_routes,
            mechanism="Strict Routing (Request-URI=first Route, Contact appended)",
        )


@dataclass(frozen=True)
class TimerEvent:
    time_s: float
    actor: str
    event_type: str
    label: str
    detail: str


class InviteClientFsm:
    """RFC 3261 Section 17.1.1 UDP INVITE Client Transaction (Timers A & B)."""

    def __init__(self, t1: float = 0.5) -> None:
        self.t1 = t1
        self.timer_b_limit = 64.0 * t1  # 32.0s by default
        self.state = "Init"
        self.events: list[TimerEvent] = []
        self.retransmit_times: list[float] = []

    def run(
        self,
        provisional_at_s: float | None = None,
        final_status: int | None = None,
        final_at_s: float | None = None,
    ) -> list[TimerEvent]:
        """Simulate INVITE client transaction deterministically until Terminated."""
        self.state = "Calling"
        self.events = [
            TimerEvent(0.0, "UAC", "SEND", "INVITE (initial)", "State=Calling, start Timer A & B")
        ]
        self.retransmit_times = []

        interval = self.t1
        next_a = interval
        t = 0.0

        while self.state in ("Calling", "Proceeding"):
            candidates: list[tuple[float, str]] = []
            if self.state == "Calling":
                candidates.append((next_a, "TIMER_A"))
                candidates.append((self.timer_b_limit, "TIMER_B"))
            if provisional_at_s is not None and provisional_at_s >= t and self.state == "Calling":
                candidates.append((provisional_at_s, "PROVISIONAL"))
            if final_at_s is not None and final_at_s >= t and final_status is not None:
                candidates.append((final_at_s, "FINAL"))

            if not candidates:
                break

            # Sort by time; process received messages before timer firing at identical timestamp
            priority = {"PROVISIONAL": 0, "FINAL": 1, "TIMER_A": 2, "TIMER_B": 3}
            candidates.sort(key=lambda item: (round(item[0], 9), priority[item[1]]))
            t, kind = candidates[0]

            if kind == "PROVISIONAL":
                self.state = "Proceeding"
                self.events.append(
                    TimerEvent(
                        round(t, 3),
                        "UAC",
                        "RECV",
                        "100 Trying / 180 Ringing",
                        "State=Proceeding (Timer A & B cancelled)",
                    )
                )
            elif kind == "FINAL":
                assert final_status is not None
                if 200 <= final_status < 300:
                    self.state = "Terminated"
                    self.events.append(
                        TimerEvent(
                            round(t, 3),
                            "UAC",
                            "RECV",
                            f"{final_status} OK",
                            "INVITE client txn Terminated; UAC core sends end-to-end ACK",
                        )
                    )
                else:
                    self.state = "Completed"
                    self.events.append(
                        TimerEvent(
                            round(t, 3),
                            "UAC",
                            "RECV",
                            f"{final_status} Final Error",
                            "State=Completed; send hop-by-hop ACK (same branch), start Timer D",
                        )
                    )
                    self.state = "Terminated"
            elif kind == "TIMER_A":
                if t >= self.timer_b_limit:
                    next_a = self.timer_b_limit + 1.0
                    continue
                self.retransmit_times.append(round(t, 3))
                self.events.append(
                    TimerEvent(
                        round(t, 3),
                        "UAC",
                        "TIMER_A",
                        f"Retransmit INVITE (#{len(self.retransmit_times)})",
                        f"Interval={interval:.1f}s (uncapped doubling)",
                    )
                )
                interval *= 2.0
                next_a = round(t + interval, 9)
            elif kind == "TIMER_B":
                self.state = "Terminated"
                self.events.append(
                    TimerEvent(
                        round(t, 3),
                        "UAC",
                        "TIMER_B",
                        "408 Request Timeout (64*T1 = 32.0s)",
                        "No response received; INVITE transaction Terminated",
                    )
                )
        return self.events


class InviteServerFsm:
    """RFC 3261 Section 17.2.1 (Timer G/H) & Section 13.3.1.4 (2xx ACK timeout)."""

    def __init__(self, t1: float = 0.5, t2: float = 4.0) -> None:
        self.t1 = t1
        self.t2 = t2
        self.timer_h_limit = 64.0 * t1  # 32.0s by default
        self.state = "Init"
        self.events: list[TimerEvent] = []
        self.retransmit_times: list[float] = []

    def run_final_response(
        self,
        status_code: int = 200,
        ack_arrives_at_s: float | None = None,
    ) -> list[TimerEvent]:
        """Simulate UAS retransmitting a final response until ACK arrives or 64*T1 expires."""
        is_2xx = 200 <= status_code < 300
        label_base = f"{status_code} OK" if is_2xx else f"{status_code} Final"
        self.state = "WaitingACK" if is_2xx else "Completed"
        self.events = [
            TimerEvent(
                0.0,
                "UAS",
                "SEND",
                f"{label_base} (initial)",
                "Start retransmission schedule min(T1*2^k, T2) until ACK or 64*T1",
            )
        ]
        self.retransmit_times = []

        interval = self.t1
        next_g = interval

        while self.state in ("WaitingACK", "Completed"):
            candidates: list[tuple[float, str]] = [
                (next_g, "TIMER_G"),
                (self.timer_h_limit, "TIMER_H"),
            ]
            if ack_arrives_at_s is not None:
                candidates.append((ack_arrives_at_s, "ACK"))
            priority = {"ACK": 0, "TIMER_G": 1, "TIMER_H": 2}
            candidates.sort(key=lambda item: (round(item[0], 9), priority[item[1]]))
            t, kind = candidates[0]

            if kind == "ACK":
                self.state = "Confirmed"
                self.events.append(
                    TimerEvent(
                        round(t, 3),
                        "UAS",
                        "RECV",
                        "ACK received",
                        "Dialog confirmed; stop 200 OK retransmissions (call stays up)",
                    )
                )
                break
            elif kind == "TIMER_G":
                if t >= self.timer_h_limit:
                    next_g = self.timer_h_limit + 1.0
                    continue
                self.retransmit_times.append(round(t, 3))
                self.events.append(
                    TimerEvent(
                        round(t, 3),
                        "UAS",
                        "TIMER_G",
                        f"Retransmit {label_base} (#{len(self.retransmit_times)})",
                        f"Interval={interval:.1f}s (capped at T2={self.t2:.1f}s)",
                    )
                )
                interval = min(interval * 2.0, self.t2)
                next_g = round(t + interval, 9)
            elif kind == "TIMER_H":
                self.state = "TimedOut"
                action = (
                    "ACK never arrived -> send BYE (32-second call drop!)"
                    if is_2xx
                    else "Timer H fired -> abort error transaction"
                )
                self.events.append(
                    TimerEvent(
                        round(t, 3),
                        "UAS",
                        "TIMER_H",
                        f"64*T1 Timeout ({self.timer_h_limit:.1f}s)",
                        action,
                    )
                )
                if is_2xx:
                    self.events.append(
                        TimerEvent(
                            round(t, 3),
                            "UAS",
                            "SEND",
                            "BYE (ACK timeout teardown)",
                            "RFC 3261 Sec 13.3.1.4: tear down unacknowledged 2xx dialog",
                        )
                    )
                break
        return self.events


@dataclass
class DropSimulationResult:
    ack_route: RouteDecision
    ack_reachable: bool
    call_dropped_at_s: float | None
    retransmit_count: int
    events: list[TimerEvent]


def simulate_32s_call_drop(
    callee_contact: str,
    proxy_record_route: str | None,
    reachable_hosts: set[str],
    t1: float = 0.5,
    t2: float = 4.0,
) -> DropSimulationResult:
    """Reproduce the classic 32-second SIP call drop end-to-end.

    When proxy omits Record-Route and Bob's Contact contains an unreachable private IP
    (e.g. 192.168.1.50), 180/200 OK still reach Alice via Via headers, RTP audio may
    even play, yet Alice's 2xx ACK goes into a black hole. Bob retransmits 200 OK for
    64*T1 = 32.0 seconds and then sends BYE!
    """
    route_set = [proxy_record_route] if proxy_record_route else []
    ack_route = SipRouteSolver.route_in_dialog_request(callee_contact, route_set)
    ack_reachable = ack_route.next_hop_host in reachable_hosts

    fsm = InviteServerFsm(t1=t1, t2=t2)
    events = fsm.run_final_response(
        status_code=200,
        ack_arrives_at_s=0.05 if ack_reachable else None,
    )
    return DropSimulationResult(
        ack_route=ack_route,
        ack_reachable=ack_reachable,
        call_dropped_at_s=None if ack_reachable else round(64.0 * t1, 3),
        retransmit_count=len(fsm.retransmit_times),
        events=events,
    )
