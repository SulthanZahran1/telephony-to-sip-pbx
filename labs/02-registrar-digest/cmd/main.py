#!/usr/bin/env python3
"""Lab 02 CLI Demo: SIP Registrar, RFC 2617/7616 Digest Auth & Multi-Contact Store."""

from pathlib import Path
import sys

LAB_DIR = Path(__file__).resolve().parent.parent
if str(LAB_DIR) not in sys.path:
    sys.path.insert(0, str(LAB_DIR))

from registrar_digest import (  # noqa: E402
    RegisterRequest,
    SipRegistrar,
    build_authorization_header,
)


def main() -> None:
    print("=" * 74)
    print("LAB 02 · SIP Registrar, RFC 2617/7616 Digest Auth & Multi-Contact Store")
    print("=" * 74)

    registrar = SipRegistrar(
        realm="pbx.local",
        user_passwords={"alice": "s3cr3t-v0ip-key"},
        algorithm="SHA-256",
        min_expires=60,
        nonce_ttl_s=60.0,
    )

    t = 1000.0
    print("\n1. Unauthenticated REGISTER -> 401 Unauthorized Challenge (SHA-256):")
    r1 = registrar.handle_register(
        RegisterRequest(
            aor="sip:alice@pbx.local",
            request_uri="sip:pbx.local",
            contact="sip:alice@10.0.0.10:5060",
            expires=300,
            call_id="reg-desk-1",
            cseq=1,
            source_ip="203.0.113.10",
            source_port=41010,
            q_value=1.0,
            user_agent="Yealink-Desk/86",
        ),
        now=t,
    )
    print(f"   <- {r1.status_code} {r1.reason} ({r1.auth_status})")
    print(f"      WWW-Authenticate: {r1.www_authenticate}")

    print("\n2. Authenticated REGISTER (Desk Phone) -> 200 OK:")
    assert r1.www_authenticate is not None
    auth_desk = build_authorization_header(
        username="alice",
        password="s3cr3t-v0ip-key",
        method="REGISTER",
        digest_uri="sip:pbx.local",
        challenge_header=r1.www_authenticate,
        cnonce="desk-cnonce-1",
        nc=1,
    )
    r2 = registrar.handle_register(
        RegisterRequest(
            aor="sip:alice@pbx.local",
            request_uri="sip:pbx.local",
            contact="sip:alice@10.0.0.10:5060",
            expires=300,
            call_id="reg-desk-1",
            cseq=2,
            source_ip="203.0.113.10",
            source_port=41010,
            q_value=1.0,
            user_agent="Yealink-Desk/86",
            authorization=auth_desk,
        ),
        now=t + 1.0,
    )
    print(f"   <- {r2.status_code} {r2.reason}: {r2.detail} (active bindings={len(r2.contacts)})")

    print("\n3. Attacker Replays Captured REGISTER (same nonce & nc=00000001):")
    replay = registrar.handle_register(
        RegisterRequest(
            aor="sip:alice@pbx.local",
            request_uri="sip:pbx.local",
            contact="sip:attacker@198.51.100.66:5060",
            expires=3600,
            call_id="reg-evil",
            cseq=1,
            source_ip="198.51.100.66",
            source_port=5060,
            authorization=auth_desk,
        ),
        now=t + 5.0,
    )
    print(f"   <- {replay.status_code} {replay.reason} [{replay.auth_status}] {replay.detail}")

    print("\n4. Second Device (Mobile Softphone) Registers Same AoR (Parallel Forking):")
    auth_mobile = build_authorization_header(
        username="alice",
        password="s3cr3t-v0ip-key",
        method="REGISTER",
        digest_uri="sip:pbx.local",
        challenge_header=r1.www_authenticate,
        cnonce="mob-cnonce-2",
        nc=2,
    )
    r_mob = registrar.handle_register(
        RegisterRequest(
            aor="sip:alice@pbx.local",
            request_uri="sip:pbx.local",
            contact="sip:alice@10.0.0.22:5061;transport=tls",
            expires=120,
            call_id="reg-mob-1",
            cseq=1,
            source_ip="203.0.113.22",
            source_port=52022,
            q_value=1.0,
            user_agent="Linphone-Mobile/5.2",
            authorization=auth_mobile,
        ),
        now=t + 10.0,
    )
    print(f"   <- {r_mob.status_code} {r_mob.reason}: active bindings={len(r_mob.contacts)}")
    fork_waves = registrar.location_store.lookup_fork_groups("sip:alice@pbx.local", now=t + 10.0)
    for idx, wave in enumerate(fork_waves, start=1):
        uris = ", ".join(f"{b.contact_uri} (q={b.q_value}, ttl={b.remaining_ttl(t+10.0)}s)" for b in wave)
        print(f"      Fork Wave #{idx} (parallel): {uris}")

    print("\n5. Stale Nonce After TTL Expiry (t + 75s -> stale=true -> transparent retry):")
    auth_stale = build_authorization_header(
        username="alice",
        password="s3cr3t-v0ip-key",
        method="REGISTER",
        digest_uri="sip:pbx.local",
        challenge_header=r1.www_authenticate,
        cnonce="desk-cnonce-3",
        nc=3,
    )
    r_stale = registrar.handle_register(
        RegisterRequest(
            aor="sip:alice@pbx.local",
            request_uri="sip:pbx.local",
            contact="sip:alice@10.0.0.10:5060",
            expires=300,
            call_id="reg-desk-1",
            cseq=3,
            source_ip="203.0.113.10",
            source_port=41010,
            authorization=auth_stale,
        ),
        now=t + 75.0,
    )
    print(f"   <- {r_stale.status_code} {r_stale.reason} [{r_stale.auth_status}] {r_stale.www_authenticate}")

    assert r_stale.www_authenticate is not None
    auth_fresh = build_authorization_header(
        username="alice",
        password="s3cr3t-v0ip-key",
        method="REGISTER",
        digest_uri="sip:pbx.local",
        challenge_header=r_stale.www_authenticate,
        cnonce="desk-cnonce-4",
        nc=1,
    )
    r_dereg = registrar.handle_register(
        RegisterRequest(
            aor="sip:alice@pbx.local",
            request_uri="sip:pbx.local",
            contact="sip:alice@10.0.0.10:5060",
            expires=0,
            call_id="reg-desk-1",
            cseq=4,
            source_ip="203.0.113.10",
            source_port=41010,
            authorization=auth_fresh,
        ),
        now=t + 76.0,
    )
    print(f"\n6. Explicit Deregistration (Expires: 0) -> {r_dereg.status_code} {r_dereg.reason}: {len(r_dereg.contacts)} remaining")

    purged = registrar.location_store.purge_expired(now=t + 200.0)
    remaining = registrar.location_store.lookup("sip:alice@pbx.local", now=t + 200.0)
    print(f"7. Clock Advance to t+200s -> purged {purged} expired mobile binding(s); active={len(remaining)}")


if __name__ == "__main__":
    main()
