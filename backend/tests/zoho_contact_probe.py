"""READ-ONLY probe to inspect how the Zoho CA contact + a sample invoice look.
Helps diagnose Zoho error 110818. Does NOT create or modify anything in Zoho."""
import asyncio, os, sys, json
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")
sys.path.insert(0, "/app/backend")
from motor.motor_asyncio import AsyncIOMotorClient
from zoho_integration import ZohoClient, _get_conn


async def main():
    client = AsyncIOMotorClient(os.environ['MONGO_URL'])
    db = client[os.environ['DB_NAME']]
    OWNER = "c6c88692-c144-406c-8dea-92f91af9d1ed"
    INV_ID = "8daacbd2-12c1-454a-91a6-c807bfc82ff1"
    inv = await db.invoices.find_one({"id": INV_ID, "owner_id": OWNER})
    print("invoice:", inv.get("invoice_no"), "amount:", inv.get("amount"), "customer_id:", inv.get("customer_id"))
    cust = await db.customers.find_one({"id": inv["customer_id"]})
    print("customer:", cust.get("name"), "zoho_contact_id:", cust.get("zoho_contact_id"))
    zc = ZohoClient(db, OWNER)
    contact = await zc.request("GET", f"/contacts/{cust['zoho_contact_id']}")
    c = contact.get("contact") or {}
    print("\n--- ZOHO CONTACT FIELDS ---")
    interesting = ["contact_id", "contact_name", "contact_type", "customer_sub_type", "is_taxable", "tax_id", "tax_name", "tax_percentage", "tax_authority_id", "tax_exemption_id", "tax_treatment", "place_of_contact", "country_code"]
    for k in interesting:
        if k in c:
            print(f"  {k}: {c[k]!r}")
    print()
    print("ALL KEYS:", sorted(c.keys()))
    client.close()


asyncio.run(main())
