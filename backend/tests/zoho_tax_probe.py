"""Safe smoke-test for the Zoho HST tax lookup — READ-ONLY, hits
/settings/taxes on the live org and caches the result. Does NOT create any
Zoho invoices or contacts. Run from /app/backend with `python3 tests/zoho_tax_probe.py`."""
import asyncio, os, sys
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")
sys.path.insert(0, "/app/backend")
from motor.motor_asyncio import AsyncIOMotorClient
from zoho_integration import _get_or_fetch_hst_tax_id, _get_conn


async def main():
    client = AsyncIOMotorClient(os.environ['MONGO_URL'])
    db = client[os.environ['DB_NAME']]
    conns = await db.zoho_connections.find({}).to_list(5)
    for c in conns:
        oid = c['owner_id']
        print(f"owner_id={oid[:8]} expires_at={c.get('expires_at')} cached_hst_tax_id={c.get('hst_tax_id')!r}")
        tax = await _get_or_fetch_hst_tax_id(db, oid)
        print(f"  → resolved hst_tax_id: {tax!r}")
        conn = await _get_conn(db, oid)
        print(f"  → cached: hst_tax_id={conn.get('hst_tax_id')!r} hst_tax_name={conn.get('hst_tax_name')!r}")
    client.close()


if __name__ == "__main__":
    asyncio.run(main())
