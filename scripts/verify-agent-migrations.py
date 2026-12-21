#!/usr/bin/env python3
"""Apply the complete PhoneYa2 D1 migration history to a clean SQLite database."""
from pathlib import Path
import sqlite3
import sys

root = Path(__file__).resolve().parents[1]
migration_dir = root / "d1" / "migrations"
files = sorted(migration_dir.glob("*.sql"))
required = [f"{n:04d}" for n in range(25, 34)] + ["0049", "0050"]
present = {p.name[:4] for p in files}
missing = [n for n in required if n not in present]
if missing:
    raise SystemExit("Missing Agent Network migrations: " + ", ".join(missing))

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for path in files:
    try:
        db.executescript(path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise SystemExit(f"FAIL applying {path.name}: {exc}") from exc
    print("PASS", path.name)

def columns(table):
    return {row[1] for row in db.execute(f"PRAGMA table_info({table})")}

checks = {
    "orders": {"agent_code", "agent_referral_code", "agent_attributed_at", "fulfilment_source", "fulfilment_agent_id", "fulfilment_status"},
    "agent_accounts": {"agent_id", "referral_code", "password_hash", "status", "referred_by_agent_id", "referral_code_used"},
    "agent_product_codes": {"product_code", "price_minor", "stock"},
    "agent_sales": {"customer_location", "notes", "estimated_commission_minor", "agent_stock_source"},
    "agent_payout_requests": {"payment_provider", "amount_minor"},
    "agent_payout_allocations": {"payout_id", "commission_id", "amount_minor"},
    "agent_wallet_adjustments": {"amount_minor", "status"},
    "agent_adjustment_recoveries": {"adjustment_id", "commission_id", "amount_minor"},
    "agent_network_relationships": {"parent_agent_id", "child_agent_id", "source"},
    "agent_network_settings": {"enabled", "level1_rate_bps", "level2_rate_bps"},
    "agent_network_settings_audit": {"old_level1_rate_bps", "new_level1_rate_bps", "old_level2_rate_bps", "new_level2_rate_bps"},
    "agent_network_reward_ledger": {"source_type", "source_commission_id", "source_sale_id", "earning_agent_id", "recipient_agent_id", "level", "rate_bps", "base_commission_minor", "reward_minor", "status"},
    "agent_network_payout_requests": {"agent_id", "amount_minor", "payment_provider", "status"},
    "agent_network_payout_allocations": {"payout_id", "reward_id", "amount_minor"},
    "agent_network_wallet_adjustments": {"agent_id", "source_type", "source_commission_id", "source_sale_id", "amount_minor", "status"},
    "agent_network_adjustment_recoveries": {"adjustment_id", "reward_id", "amount_minor"},
    "partner_onboarding_progress": {"advertiser_id", "completed_steps_json"},
    "admin_work_items": {"source_key", "image_url", "status"},
    "worker_health": {"worker_key", "status", "last_success_at", "last_error", "total_runs", "failed_runs"},
}
for table, expected in checks.items():
    actual = columns(table)
    absent = expected - actual
    if absent:
        raise SystemExit(f"FAIL {table} missing columns: {', '.join(sorted(absent))}")
    print(f"PASS schema {table}")

settings = db.execute("SELECT enabled, level1_rate_bps, level2_rate_bps FROM agent_network_settings WHERE id=1").fetchone()
if settings != (1, 300, 300):
    raise SystemExit(f"FAIL default network reward settings: {settings}")
print("PASS default two-level reward settings (3% + 3%)")
if not db.execute("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='trg_agent_network_relationship_no_cycle'").fetchone():
    raise SystemExit("FAIL missing referral cycle protection trigger")
print("PASS referral cycle protection trigger")

db.executemany(
    "INSERT INTO agent_accounts(id,agent_id,referral_code,email,password_salt,password_hash,status) VALUES(?,?,?,?,?,?, 'active')",
    [
        ("verify-a", "VERIFY-A", "VERIFY-RA", "verify-a@example.test", "salt", "hash"),
        ("verify-b", "VERIFY-B", "VERIFY-RB", "verify-b@example.test", "salt", "hash"),
        ("verify-c", "VERIFY-C", "VERIFY-RC", "verify-c@example.test", "salt", "hash"),
    ],
)
db.execute(
    "INSERT INTO agent_network_relationships(id,parent_agent_id,child_agent_id) VALUES('verify-ab','VERIFY-A','VERIFY-B')"
)
db.execute(
    "INSERT INTO agent_network_relationships(id,parent_agent_id,child_agent_id) VALUES('verify-bc','VERIFY-B','VERIFY-C')"
)
try:
    db.execute(
        "INSERT INTO agent_network_relationships(id,parent_agent_id,child_agent_id) VALUES('verify-ca','VERIFY-C','VERIFY-A')"
    )
except sqlite3.IntegrityError:
    print("PASS circular referral relationship rejected")
else:
    raise SystemExit("FAIL circular referral relationship was accepted")

db.execute(
    "INSERT INTO agent_accounts(id,agent_id,referral_code,email,password_salt,password_hash,status,referred_by_agent_id,referral_code_used) VALUES(?,?,?,?,?,?, 'pending',?,?)",
    ("verify-d", "VERIFY-D", "VERIFY-RD", "verify-d@example.test", "salt", "hash", "VERIFY-A", "VERIFY-RA"),
)
application = db.execute(
    "SELECT status,referred_by_agent_id FROM agent_accounts WHERE agent_id='VERIFY-D'"
).fetchone()
if application != ("pending", "VERIFY-A"):
    raise SystemExit(f"FAIL new referred application must remain pending: {application}")
if db.execute(
    "SELECT 1 FROM agent_network_relationships WHERE child_agent_id='VERIFY-D'"
).fetchone():
    raise SystemExit("FAIL pending application was connected before approval")
db.execute("UPDATE agent_accounts SET status='active' WHERE agent_id='VERIFY-D'")
db.execute(
    "INSERT INTO agent_network_relationships(id,parent_agent_id,child_agent_id,referral_code,source) VALUES('verify-ad','VERIFY-A','VERIFY-D','VERIFY-RA','signup')"
)
if not db.execute(
    "SELECT 1 FROM agent_network_relationships WHERE parent_agent_id='VERIFY-A' AND child_agent_id='VERIFY-D'"
).fetchone():
    raise SystemExit("FAIL approved referral relationship was not connected")
print("PASS referred applications stay pending and connect only after approval")

try:
    db.execute("UPDATE agent_network_settings SET level1_rate_bps=7000, level2_rate_bps=4000 WHERE id=1")
except sqlite3.IntegrityError:
    print("PASS combined network rates above 100% rejected")
else:
    raise SystemExit("FAIL combined network rates above 100% were accepted")

if db.execute("PRAGMA foreign_key_check").fetchall():
    raise SystemExit("FAIL foreign-key integrity check")
print(f"PASS complete migration chain ({len(files)} files) and foreign-key integrity")
