#!/usr/bin/env python3
"""Lab 06 CLI Demo: Edge SBC Hardening, STIR/SHAKEN, DNS SRV, Graceful Drain & HEP3."""

from pathlib import Path
import sys

LAB_DIR = Path(__file__).resolve().parent.parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from edge_security_scale import (  # noqa: E402
    B2buaNode,
    DispatcherPool,
    DnsSrvRecord,
    HepCollector,
    HepEvent,
    PikeRateLimiter,
    TollFraudGuard,
    normalize_e164,
    resolve_dns_srv,
    sign_passport_token,
    verify_stir_shaken,
)


def main() -> None:
    print("=" * 78)
    print("LAB 06 · Edge SBC Hardening, STIR/SHAKEN, DNS SRV, Graceful Drain & HEP3")
    print("=" * 78)

    # 1. Kamailio pike flood limiter blocking SIPVicious burst
    print("\n1. Edge SBC `pike` Sliding-Window Flood Limiter:")
    pike = PikeRateLimiter(window_seconds=2.0, max_requests=5, ban_seconds=60.0)
    ua_block = pike.check("198.51.100.99", now=10.0, user_agent="friendly-scanner")
    print(f"   SIPVicious UA    : allowed={ua_block.allowed} | {ua_block.reason}")
    flood_allowed = 0
    flood_blocked = 0
    for i in range(12):
        dec = pike.check("203.0.113.77", now=10.0 + i * 0.1, user_agent="Custom-SIP/1.0")
        if dec.allowed:
            flood_allowed += 1
        else:
            flood_blocked += 1
    legit = pike.check("192.0.2.15", now=11.0, user_agent="Yealink/86")
    print(f"   12-req/1.2s burst: allowed={flood_allowed}, blocked={flood_blocked} | Legit IP allowed={legit.allowed}")

    # 2. Outbound Toll-Fraud Geo & Concurrency Guard
    print("\n2. Outbound Toll-Fraud Geo & Concurrency Guard:")
    guard = TollFraudGuard(allowed_prefixes=("+1", "+62"), max_concurrent_per_account=2)
    for cid, raw_num, cc in [
        ("c1", "0812-3456-7890", "62"),
        ("c2", "415-555-0199", "1"),
        ("c3", "415-555-0198", "1"),     # Exceeds 2 concurrent calls!
        ("c4", "+19005551234", "1"),     # Premium-rate blocked!
        ("c5", "+252615551234", "1"),    # High-risk geo blocked!
    ]:
        e164 = normalize_e164(raw_num, default_country_code=cc)
        d = guard.authorize_outbound("acct-1001", cid, e164)
        print(f"   {raw_num:<16} -> {e164:<15} | SIP {d.sip_status} allowed={str(d.allowed):<5} | {d.reason}")

    # 3. STIR/SHAKEN Attestation A/B/C & Tamper Rejection
    print("\n3. STIR/SHAKEN PASSporT Verification & Attestation Policy:")
    cert_url = "https://sti-ca.example/carrier-a.pem"
    trusted = {cert_url: "carrier-a-signing-secret"}
    now_ep = 1700000100
    tok_a = sign_passport_token("+14155550100", "+12125550199", "A", now_ep - 5, "orig-1", trusted[cert_url], cert_url)
    tok_c = sign_passport_token("+628123456789", "+12125550199", "C", now_ep - 5, "orig-2", trusted[cert_url], cert_url)
    res_a = verify_stir_shaken(tok_a, "+14155550100", "+12125550199", now_ep, trusted)
    res_c = verify_stir_shaken(tok_c, "+628123456789", "+12125550199", now_ep, trusted)
    res_spoof = verify_stir_shaken(tok_a, "+19995550000", "+12125550199", now_ep, trusted)
    for label, r in [("Attestation A", res_a), ("Attestation C", res_c), ("Spoofed From ", res_spoof)]:
        print(f"   {label} | valid={str(r.signature_valid):<5} verstat={r.verstat:<20} action={r.policy_action:<20} | {r.reason}")

    # 4. RFC 3263 DNS SRV Priority/Weight + B2BUA Dispatcher Graceful Drain
    print("\n4. RFC 3263 DNS SRV Failover & Zero-Drop B2BUA Dispatcher Graceful Drain:")
    srv_records = [
        DnsSrvRecord("sbc-primary-a.pbx.example", 5061, priority=10, weight=70, healthy=True),
        DnsSrvRecord("sbc-primary-b.pbx.example", 5061, priority=10, weight=30, healthy=True),
        DnsSrvRecord("sbc-dr-backup.pbx.example", 5061, priority=20, weight=100, healthy=True),
    ]
    resolved = resolve_dns_srv(srv_records, seed=42)
    print("   SRV Order        :", " -> ".join(f"{r.target}:{r.port}(p={r.priority},w={r.weight})" for r in resolved))

    pool = DispatcherPool([
        B2buaNode("fs-01", "10.20.0.11:5080", weight=1),
        B2buaNode("fs-02", "10.20.0.12:5080", weight=1),
    ])
    c_a = pool.dispatch_new_call("call-1")
    c_b = pool.dispatch_new_call("call-2")
    in_flight = pool.begin_graceful_drain("fs-01")
    c_c = pool.dispatch_new_call("call-3")
    c_d = pool.dispatch_new_call("call-4")
    print(f"   Initial calls    : call-1->{c_a.node_id}, call-2->{c_b.node_id}")
    print(f"   Draining fs-01   : {in_flight} active call(s) preserved; new calls -> call-3:{c_c.node_id}, call-4:{c_d.node_id}")
    pool.end_call("call-1")
    print(f"   After call-1 end : fs-01 ready_for_shutdown={pool.is_ready_for_shutdown('fs-01')} | dropped_calls={pool.dropped_calls}")

    # 5. HEP3 Unified Call Trace Correlating Leg A <-> Leg B via X-CID
    print("\n5. HEP3 Event Collector (Unified Leg A + RTPEngine + Leg B Trace via X-CID):")
    hep = HepCollector()
    hep.ingest(HepEvent(0.000, "kamailio-edge-1", "SIP", "203.0.113.5", "10.20.0.1", "legA-cid-99", None, "INVITE sip:+12125550199"))
    hep.ingest(HepEvent(0.004, "kamailio-edge-1", "SIP", "10.20.0.1", "10.20.0.12", "legA-cid-99", None, "INVITE -> dispatcher fs-02"))
    hep.ingest(HepEvent(0.012, "freeswitch-02", "SIP", "10.20.0.12", "10.20.0.1", "legB-cid-77", "legA-cid-99", "INVITE trunk (X-CID: legA-cid-99)"))
    hep.ingest(HepEvent(0.018, "kamailio-edge-1", "SIP", "10.20.0.1", "198.51.100.5", "legB-cid-77", "legA-cid-99", "INVITE -> ITSP Trunk (STIR Attest A)"))
    hep.ingest(HepEvent(1.250, "freeswitch-02", "SIP", "10.20.0.12", "10.20.0.1", "legA-cid-99", None, "200 OK (Call Answered)"))
    hep.ingest(HepEvent(5.000, "rtpengine-01", "RTCP", "10.20.0.2", "10.20.0.12", "legB-cid-77", "legA-cid-99", "RTCP RR jitter=3.2ms loss=0%", mos=4.38))
    hep.ingest(HepEvent(2.000, "kamailio-edge-1", "SIP", "192.0.2.99", "10.20.0.1", "unrelated-cid", None, "OPTIONS keepalive"))

    unified = hep.correlate_call("legA-cid-99")
    for ev in unified:
        mos_str = f" MOS={ev.mos:.2f}" if ev.mos is not None else ""
        print(f"   t={ev.timestamp_s:6.3f}s [{ev.capture_node:<15}] {ev.protocol:<4} cid={ev.call_id:<11} | {ev.summary}{mos_str}")


if __name__ == "__main__":
    main()
