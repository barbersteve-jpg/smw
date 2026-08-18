"""Seed/cleanup temporary invoices for Zoho chip UI verification.

Usage:
  python /app/test_reports/zoho_chip_seed_iter37.py seed
  python /app/test_reports/zoho_chip_seed_iter37.py cleanup

No Zoho sync is triggered: this writes directly to MongoDB and only creates
temporary QA invoice rows with distinct ids, then removes them.
"""

from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from pymongo import MongoClient

ROOT = Path(__file__).resolve().parents[1]
ENV = ROOT / "backend" / ".env"
IDS = [
    "qa-zoho-chip-green-iter37",
    "qa-zoho-chip-red-iter37",
    "qa-zoho-chip-grey-iter37",
]


def read_env():
    data = {}
    for line in ENV.read_text().splitlines():
        if not line.strip() or line.strip().startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        data[key.strip()] = val.strip().strip('"')
    return data


def db():
    env = read_env()
    return MongoClient(env["MONGO_URL"])[env["DB_NAME"]]


def cleanup(database):
    return database.invoices.delete_many({"id": {"$in": IDS}}).deleted_count


def seed(database):
    cleanup(database)
    user = database.users.find_one({"email": "steve@simcoemobilewash.com"})
    assert user, "Owner user not found"
    now = datetime.now(timezone.utc)
    base = {
        "owner_id": user["id"],
        "tenant_id": user.get("active_tenant_id") or "smw",
        "customer_name": "QA Zoho Chip Customer",
        "customer_email": "qa-zoho-chip@example.com",
        "amount": 113.0,
        "currency": "CAD",
        "kind": "standard",
        "status": "draft",
        "public_token": "qa-token-iter37",
        "due_date": (now + timedelta(days=30)).date().isoformat(),
        "created_at": now.isoformat(),
    }
    docs = [
        {
            **base,
            "id": IDS[0],
            "invoice_no": "QA-ZOHO-GREEN-ITER37",
            "title": "QA green Zoho chip",
            "zoho_invoice_id": "qa-zoho-id-iter37",
            "zoho_last_sync_at": now.isoformat(),
        },
        {
            **base,
            "id": IDS[1],
            "invoice_no": "QA-ZOHO-RED-ITER37",
            "title": "QA red Zoho chip",
            "zoho_sync_error": "QA forced sync failure",
        },
        {
            **base,
            "id": IDS[2],
            "invoice_no": "QA-ZOHO-GREY-ITER37",
            "title": "QA grey Zoho chip",
        },
    ]
    database.invoices.insert_many(docs)
    return len(docs)


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in {"seed", "cleanup"}:
        raise SystemExit("Usage: zoho_chip_seed_iter37.py seed|cleanup")
    database = db()
    if sys.argv[1] == "seed":
        print({"seeded": seed(database), "ids": IDS})
    else:
        print({"deleted": cleanup(database), "ids": IDS})


if __name__ == "__main__":
    main()