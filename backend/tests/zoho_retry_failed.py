"""One-time retry: re-push every invoice with a `zoho_sync_error` through sync_invoice.
Idempotent — sync_invoice PUTs when zoho_invoice_id already exists, POSTs when it doesn't."""
import asyncio, os, sys
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")
sys.path.insert(0, "/app/backend")
from motor.motor_asyncio import AsyncIOMotorClient
from zoho_integration import sync_invoice


async def main():
    client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    db = client[os.environ["DB_NAME"]]
    OWNER = "c6c88692-c144-406c-8dea-92f91af9d1ed"
    cursor = db.invoices.find(
        {"owner_id": OWNER, "zoho_sync_error": {"$exists": True, "$ne": ""}},
        {"_id": 0, "id": 1, "invoice_no": 1, "zoho_invoice_id": 1, "zoho_sync_error": 1, "amount": 1},
    )
    failed = await cursor.to_list(10000)
    print(f"Found {len(failed)} invoice(s) with Zoho sync errors - retrying...\n")
    ok_count = 0
    fail_count = 0
    for i, inv in enumerate(failed, 1):
        iid = inv["id"]
        no = inv.get("invoice_no") or iid[:8]
        mode = "UPDATE" if inv.get("zoho_invoice_id") else "CREATE"
        try:
            ok = await sync_invoice(db, OWNER, iid)
        except Exception as e:
            ok = False
        if ok:
            ok_count += 1
            print(f"  [{i:>3}/{len(failed)}] OK  {no} ({mode})")
        else:
            fail_count += 1
            fresh = await db.invoices.find_one({"id": iid}, {"_id": 0, "zoho_sync_error": 1})
            new_err = (fresh or {}).get("zoho_sync_error") or ""
            print(f"  [{i:>3}/{len(failed)}] XX  {no} ({mode}) -> {new_err[:120]}")
    print(f"\nDone. Successes: {ok_count}   Still failing: {fail_count}")
    client.close()


if __name__ == "__main__":
    asyncio.run(main())
