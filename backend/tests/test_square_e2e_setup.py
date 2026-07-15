"""Square E2E setup helper: creates a test customer + invoice + public token.

Also provides a verification/cleanup mode. Called by the playwright browser
test to obtain the payment URL, then to verify final state and clean up.
"""
import json
import os
import sys

import requests

BASE = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/") + "/api"
ADMIN = {"email": "steve@simcoemobilewash.com", "password": "Harman68#"}


def login():
    s = requests.Session()
    r = s.post(f"{BASE}/auth/login", json=ADMIN, timeout=30)
    r.raise_for_status()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


def create():
    s = login()
    cust = s.post(f"{BASE}/customers", json={
        "name": "SQUARE E2E Test",
        "email": "square_e2e@simcoemobilewash.com",
        "phone": "705-555-8811",
    }, timeout=30)
    cust.raise_for_status()
    cid = cust.json()["id"]
    inv = s.post(f"{BASE}/invoices", json={
        "customer_id": cid,
        "amount": 56.50,
        "currency": "CAD",
        "kind": "standard",
        "notes": "Square E2E automated test invoice",
    }, timeout=30)
    inv.raise_for_status()
    iid = inv.json()["id"]
    # Generate public token via send
    s.post(f"{BASE}/invoices/{iid}/send", timeout=60)
    listing = s.get(f"{BASE}/invoices", timeout=30).json()
    row = next(i for i in listing if i["id"] == iid)
    print(json.dumps({
        "customer_id": cid,
        "invoice_id": iid,
        "invoice_no": row.get("invoice_no"),
        "public_token": row.get("public_token"),
        "amount": row.get("amount"),
    }))


def verify(iid):
    s = login()
    listing = s.get(f"{BASE}/invoices", timeout=30).json()
    row = next((i for i in listing if i["id"] == iid), None)
    print(json.dumps(row, default=str))


def cleanup(iid, cid):
    s = login()
    d1 = s.delete(f"{BASE}/invoices/{iid}", timeout=30)
    d2 = s.delete(f"{BASE}/customers/{cid}", timeout=30)
    print(json.dumps({"invoice_delete": d1.status_code, "customer_delete": d2.status_code}))


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else "create"
    if action == "create":
        create()
    elif action == "verify":
        verify(sys.argv[2])
    elif action == "cleanup":
        cleanup(sys.argv[2], sys.argv[3])
