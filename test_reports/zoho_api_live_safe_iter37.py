"""Safe live-preview API checks for iteration 37.

This script logs in as the owner and reads invoices/Zoho status/logs only.
It does NOT start Zoho backfill and does NOT call any Zoho Books API.
"""

import json
import os
from pathlib import Path

import httpx


ROOT = Path(__file__).resolve().parents[1]
FRONTEND_ENV = ROOT / "frontend" / ".env"


def backend_url():
    for line in FRONTEND_ENV.read_text().splitlines():
        if line.startswith("REACT_APP_BACKEND_URL="):
            return line.split("=", 1)[1].strip().strip('"')
    return os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001")


def main():
    base = backend_url().rstrip("/")
    result = {"base_url": base}
    with httpx.Client(base_url=base, timeout=30.0, follow_redirects=False) as client:
        login = client.post(
            "/api/auth/login",
            json={"email": "steve@simcoemobilewash.com", "password": "Harman68#"},
        )
        result["login_status"] = login.status_code
        assert login.status_code == 200, login.text
        token = login.json().get("access_token")
        assert token, login.text
        client.headers.update({"Authorization": f"Bearer {token}"})

        invoices = client.get("/api/invoices")
        result["invoices_status"] = invoices.status_code
        assert invoices.status_code == 200, invoices.text
        invoice_docs = invoices.json()
        assert isinstance(invoice_docs, list), invoice_docs
        result["invoice_count"] = len(invoice_docs)
        result["zoho_chip_truth_counts"] = {
            "green_synced_has_zoho_invoice_id": sum(1 for inv in invoice_docs if inv.get("zoho_invoice_id")),
            "red_failed_has_zoho_sync_error_only": sum(1 for inv in invoice_docs if (not inv.get("zoho_invoice_id")) and inv.get("zoho_sync_error")),
            "grey_unsynced_no_id_no_error": sum(1 for inv in invoice_docs if (not inv.get("zoho_invoice_id")) and (not inv.get("zoho_sync_error"))),
        }
        result["sample_invoice_numbers"] = [inv.get("invoice_no") for inv in invoice_docs[:5]]

        logs = client.get("/api/zoho/logs")
        result["zoho_logs_status"] = logs.status_code
        assert logs.status_code == 200, logs.text
        logs_json = logs.json()
        assert isinstance(logs_json, list), logs_json
        result["zoho_logs_count_returned"] = len(logs_json)

        # The review request mentions /api/zoho/log singular; current app route is /api/zoho/logs.
        singular = client.get("/api/zoho/log")
        result["zoho_log_singular_status"] = singular.status_code

        status = client.get("/api/zoho/backfill/status")
        result["backfill_status_endpoint_status"] = status.status_code
        assert status.status_code == 200, status.text
        result["backfill_status_state"] = (status.json() or {}).get("state")

    print(json.dumps(result, indent=2))
    print("RESULT: PASS - live preview reads only; no Zoho backfill/sync was started.")


if __name__ == "__main__":
    main()