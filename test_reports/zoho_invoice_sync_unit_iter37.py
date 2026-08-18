"""Focused verification for iteration 37 Zoho invoice-number sync bug.

This script intentionally stubs Zoho Books calls. It must never call
zohoapis.ca or the user's live Zoho org.
"""

import asyncio
import json
import sys
from pathlib import Path

from fastapi import APIRouter, FastAPI
import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import zoho_integration  # noqa: E402


class FakeCursor:
    def __init__(self, docs):
        self.docs = list(docs)

    def sort(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    async def to_list(self, length=None):
        docs = self.docs[: length or len(self.docs)]
        return [dict(d) for d in docs]


class FakeCollection:
    def __init__(self, docs=None):
        self.docs = [dict(d) for d in (docs or [])]
        self.inserted = []
        self.updates = []

    def _matches(self, doc, query):
        for key, val in (query or {}).items():
            if isinstance(val, dict) and "$in" in val:
                if doc.get(key) not in val["$in"]:
                    return False
            elif doc.get(key) != val:
                return False
        return True

    async def find_one(self, query=None, *args, **kwargs):
        for doc in self.docs:
            if self._matches(doc, query):
                return dict(doc)
        return None

    def find(self, query=None, projection=None):
        docs = [dict(d) for d in self.docs if self._matches(d, query)]
        if projection:
            projected = []
            include_keys = [k for k, v in projection.items() if v and k != "_id"]
            for doc in docs:
                projected.append({k: doc.get(k) for k in include_keys if k in doc})
            docs = projected
        return FakeCursor(docs)

    async def update_one(self, query, update, upsert=False):
        self.updates.append({"query": dict(query), "update": dict(update), "upsert": upsert})
        target = None
        for doc in self.docs:
            if self._matches(doc, query):
                target = doc
                break
        if target is None and upsert:
            target = dict(query)
            self.docs.append(target)
        if target is not None:
            for key, val in update.get("$set", {}).items():
                target[key] = val
            for key in update.get("$unset", {}).keys():
                target.pop(key, None)
        return type("Result", (), {"matched_count": 1 if target else 0})()

    async def insert_one(self, doc):
        self.inserted.append(dict(doc))
        self.docs.append(dict(doc))
        return type("Result", (), {"inserted_id": doc.get("id")})()

    async def count_documents(self, query):
        return len([d for d in self.docs if self._matches(d, query)])


class FakeDB:
    def __init__(self, invoice):
        self.zoho_connections = FakeCollection([
            {
                "owner_id": "owner-1",
                "organization_id": "fake-org",
                "access_token": "fake-token",
                "refresh_token": "fake-refresh",
                "region": "ca",
            }
        ])
        self.invoices = FakeCollection([invoice])
        self.customers = FakeCollection([
            {
                "id": "cust-1",
                "owner_id": "owner-1",
                "name": "Customer One",
                "zoho_contact_id": "zoho-contact-1",
            }
        ])
        self.zoho_sync_log = FakeCollection([
            {
                "_id": "mongo-id",
                "id": "log-1",
                "owner_id": "owner-1",
                "entity_type": "invoice",
                "entity_id": invoice["id"],
                "operation": "create",
                "status": "success",
                "attempted_at": "2026-07-01T00:00:00+00:00",
            }
        ])
        self.zoho_backfill_jobs = FakeCollection([])


def sample_invoice(existing_zoho_id=None):
    doc = {
        "id": "inv-1",
        "owner_id": "owner-1",
        "customer_id": "cust-1",
        "customer_name": "Customer One",
        "invoice_no": "SMW-2026-0042",
        "amount": 113.0,
        "title": "Fleet wash",
        "created_at": "2026-07-01T12:00:00+00:00",
        "due_date": "2026-07-31",
    }
    if existing_zoho_id:
        doc["zoho_invoice_id"] = existing_zoho_id
    return doc


async def assert_invoice_payload_and_sync_params():
    payload = zoho_integration.build_invoice_payload(sample_invoice(), zoho_contact_id="contact-123")
    assert payload["invoice_number"] == "SMW-2026-0042", payload
    assert payload["reference_number"] == "SMW-2026-0042", payload
    assert payload["customer_id"] == "contact-123", payload

    original_request = zoho_integration.ZohoClient.request
    calls = []

    async def fake_request(self, method, path, *, params=None, json=None):
        calls.append({"method": method, "path": path, "params": params, "json": json})
        if method == "POST" and path == "/invoices":
            return {"invoice": {"invoice_id": "zoho-invoice-new"}}
        return {"invoice": {"invoice_id": "zoho-invoice-existing"}}

    zoho_integration.ZohoClient.request = fake_request
    try:
        await zoho_integration.sync_invoice(FakeDB(sample_invoice()), "owner-1", "inv-1")
        await zoho_integration.sync_invoice(FakeDB(sample_invoice("zoho-invoice-old")), "owner-1", "inv-1")
    finally:
        zoho_integration.ZohoClient.request = original_request

    post = next(c for c in calls if c["method"] == "POST" and c["path"] == "/invoices")
    put = next(c for c in calls if c["method"] == "PUT" and c["path"] == "/invoices/zoho-invoice-old")
    for call in (post, put):
        assert call["params"] == {"ignore_auto_number_generation": "true"}, call
        assert call["json"]["invoice_number"] == "SMW-2026-0042", call
        assert call["json"]["reference_number"] == "SMW-2026-0042", call
    return {"payload": payload, "calls": calls}


async def assert_routes_with_fake_db():
    invoice = sample_invoice()
    fake_db = FakeDB(invoice)
    app = FastAPI()
    api = APIRouter(prefix="/api")

    async def fake_user():
        return {"id": "owner-1", "email": "steve@simcoemobilewash.com"}

    original_sync_customer = zoho_integration.sync_customer
    original_sync_invoice = zoho_integration.sync_invoice
    sync_calls = []

    async def fake_sync_customer(db, owner_id, customer_id):
        sync_calls.append(("customer", owner_id, customer_id))
        await asyncio.sleep(0.05)

    async def fake_sync_invoice(db, owner_id, invoice_id):
        sync_calls.append(("invoice", owner_id, invoice_id))
        await asyncio.sleep(0.05)

    zoho_integration.sync_customer = fake_sync_customer
    zoho_integration.sync_invoice = fake_sync_invoice
    try:
        zoho_integration.register_routes(api, fake_user, fake_db)
        app.include_router(api)
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            logs = await client.get("/api/zoho/logs")
            assert logs.status_code == 200, logs.text
            logs_json = logs.json()
            assert isinstance(logs_json, list) and logs_json[0]["status"] == "success", logs_json

            singular_log = await client.get("/api/zoho/log")

            backfill = await client.post("/api/zoho/backfill")
            assert backfill.status_code == 200, backfill.text
            assert backfill.json() == {"ok": True, "queued": 2}, backfill.json()
            cancel = await client.post("/api/zoho/backfill/cancel")
            assert cancel.status_code == 200, cancel.text
            await asyncio.sleep(0.1)
            status = await client.get("/api/zoho/backfill/status")
            assert status.status_code == 200, status.text

        return {
            "logs_endpoint_status": logs.status_code,
            "singular_log_endpoint_status": singular_log.status_code,
            "backfill_response": backfill.json(),
            "cancel_response": cancel.json(),
            "backfill_status": status.json(),
            "mock_sync_calls": sync_calls,
        }
    finally:
        zoho_integration.sync_customer = original_sync_customer
        zoho_integration.sync_invoice = original_sync_invoice


async def main():
    print("Test plan: verify SMW invoice_number payload, mocked POST/PUT params, safe Zoho logs/backfill routes. No relevant testing skill found.")
    sync_result = await assert_invoice_payload_and_sync_params()
    route_result = await assert_routes_with_fake_db()
    print(json.dumps({"sync_result": sync_result, "route_result": route_result}, indent=2, default=str))
    print("RESULT: PASS - Zoho Books API calls were MOCKED/STUBBED; no real Zoho HTTP requests were made.")


if __name__ == "__main__":
    asyncio.run(main())