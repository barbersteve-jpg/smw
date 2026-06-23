"""One-shot seed: ensure a 'tech@simcoemobilewash.com' user exists with a linked
staff record and at least one job scheduled today, so the Field Tech PWA can be
end-to-end tested.

Run from inside /app/backend:
    python -m scripts.seed_tech_user
"""
import asyncio
import os
import uuid
from datetime import datetime, timezone, timedelta

from motor.motor_asyncio import AsyncIOMotorClient
import bcrypt
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ.get("DB_NAME", "smw_db")

TECH_EMAIL = "tech@simcoemobilewash.com"
TECH_PASSWORD = "Tech1234!"
TECH_NAME = "Test Tech"


def _hash(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


async def main():
    client = AsyncIOMotorClient(MONGO_URL)
    db = client[DB_NAME]

    # 1) Find the admin's owner_id so all of Steve's existing customers stay in scope.
    admin = await db.users.find_one({"email": "steve@simcoemobilewash.com"})
    if not admin:
        print("Admin user not found — aborting.")
        return
    admin_id = admin["id"]
    tenant_ids = admin.get("tenant_ids") or ["smw"]

    # 2) Upsert the tech user.
    user = await db.users.find_one({"email": TECH_EMAIL})
    if not user:
        user = {
            "id": str(uuid.uuid4()),
            "email": TECH_EMAIL,
            "name": TECH_NAME,
            "password_hash": _hash(TECH_PASSWORD),
            "role": "tech",
            "plan": "core",
            "tenant_ids": tenant_ids,
            "active_tenant_id": tenant_ids[0],
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        await db.users.insert_one(user)
        print(f"Created user {TECH_EMAIL}")
    else:
        await db.users.update_one(
            {"id": user["id"]},
            {"$set": {
                "password_hash": _hash(TECH_PASSWORD),
                "role": "tech",
                "tenant_ids": tenant_ids,
                "active_tenant_id": tenant_ids[0],
            }},
        )
        print(f"Updated user {TECH_EMAIL}")

    # 3) Upsert staff record (same email — that's how tech.py links them).
    staff = await db.staff.find_one({"email": TECH_EMAIL})
    if not staff:
        staff = {
            "id": str(uuid.uuid4()),
            "owner_id": admin_id,
            "tenant_id": tenant_ids[0],
            "name": TECH_NAME,
            "role": "Tech",
            "email": TECH_EMAIL,
            "phone": "+17055551234",
            "color": "#10b981",
            "active": True,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        await db.staff.insert_one(staff)
        print(f"Created staff record for {TECH_EMAIL}")
    else:
        await db.staff.update_one({"id": staff["id"]}, {"$set": {"active": True}})
        print(f"Staff record exists for {TECH_EMAIL}")

    # 4) Ensure one test job today, assigned to this tech, with a linked customer
    #    that has a form template (for checklist testing).
    customer = await db.customers.find_one({"owner_id": admin_id})
    if not customer:
        print("No customer in DB — skipping job seed")
        client.close()
        return

    # If the customer doesn't have a form, attach a small one so the checklist
    # is exercisable end-to-end.
    if not customer.get("form") or not (customer.get("form") or {}).get("sections"):
        form_doc = {
            "title": "Daily Job Checklist",
            "description": "Quick on-site checklist for the field tech.",
            "active": True,
            "sections": [
                {
                    "id": "sec1",
                    "title": "Arrival",
                    "fields": [
                        {"id": "f_arrival_time", "type": "text", "label": "Arrival time", "required": True, "placeholder": "e.g. 9:15 AM", "options": []},
                        {"id": "f_water_ok", "type": "checkbox", "label": "Water source available", "required": False, "options": [], "placeholder": ""},
                    ],
                },
                {
                    "id": "sec2",
                    "title": "Work performed",
                    "fields": [
                        {"id": "f_areas", "type": "toggle_grid", "label": "Areas serviced", "required": True, "options": ["Driveway", "Walkway", "Patio", "Siding", "Roof"], "placeholder": ""},
                        {"id": "f_notes", "type": "textarea", "label": "Notes", "required": False, "options": [], "placeholder": "Anything the office should know…"},
                    ],
                },
            ],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        await db.customers.update_one({"id": customer["id"]}, {"$set": {"form": form_doc}})
        print(f"Attached checklist form to customer {customer.get('name')}")

    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT15:00:00+00:00")
    existing_job = await db.jobs.find_one({"staff_ids": staff["id"], "scheduled_at": {"$regex": datetime.now(timezone.utc).strftime("%Y-%m-%d")}})
    if not existing_job:
        job = {
            "id": str(uuid.uuid4()),
            "owner_id": admin_id,
            "tenant_id": tenant_ids[0],
            "title": "Field Tech Demo Job",
            "customer_id": customer["id"],
            "customer_name": customer.get("name", ""),
            "customer_phone": customer.get("phone", ""),
            "description": "Demo job for testing the Field Tech PWA.",
            "address": customer.get("address", "1 Demo Street, Barrie, ON"),
            "scheduled_at": today_iso,
            "status": "scheduled",
            "price": 350.0,
            "staff_ids": [staff["id"]],
            "line_items": [],
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        await db.jobs.insert_one(job)
        print(f"Created demo job {job['id']} for today")
    else:
        # Make sure it has a customer_id (older test jobs may not).
        if not existing_job.get("customer_id"):
            await db.jobs.update_one(
                {"id": existing_job["id"]},
                {"$set": {"customer_id": customer["id"], "customer_name": customer.get("name", "")}},
            )
        print(f"Demo job already exists: {existing_job['id']}")

    # Schedule one job for tomorrow too so the "Upcoming" list is exercised.
    tomorrow_iso = (datetime.now(timezone.utc) + timedelta(days=1)).strftime("%Y-%m-%dT10:30:00+00:00")
    tomorrow_str = (datetime.now(timezone.utc) + timedelta(days=1)).strftime("%Y-%m-%d")
    tomorrow_exists = await db.jobs.find_one(
        {"staff_ids": staff["id"], "scheduled_at": {"$regex": tomorrow_str}}
    )
    if not tomorrow_exists:
        await db.jobs.insert_one({
            "id": str(uuid.uuid4()),
            "owner_id": admin_id,
            "tenant_id": tenant_ids[0],
            "title": "Tomorrow's Demo Job",
            "customer_id": customer["id"],
            "customer_name": customer.get("name", ""),
            "description": "Second test job (upcoming).",
            "address": customer.get("address", "2 Demo Street"),
            "scheduled_at": tomorrow_iso,
            "status": "scheduled",
            "price": 250.0,
            "staff_ids": [staff["id"]],
            "line_items": [],
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        print("Created tomorrow's demo job")

    print(f"\n✅ Tech login: {TECH_EMAIL} / {TECH_PASSWORD}")
    print("   URL:  /tech/login")
    client.close()


if __name__ == "__main__":
    asyncio.run(main())
