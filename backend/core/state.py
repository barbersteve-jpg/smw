"""Shared application state: Mongo client, JWT settings, caches, branding constants.

Modules under `routes/` import from here so they don't need to reach back into
`server.py` (which would create circular imports)."""
import os
from typing import Dict
from motor.motor_asyncio import AsyncIOMotorClient


# ---------------------------- Mongo ----------------------------
mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]


# ---------------------------- Constants ----------------------------
JWT_ALGORITHM = "HS256"
JWT_SECRET = os.environ["JWT_SECRET"]
STRIPE_API_KEY = os.environ.get("STRIPE_API_KEY", "sk_test_emergent")

SMW_LOGO_URL = "https://customer-assets.emergentagent.com/job_service-dispatch-50/artifacts/8uvslvfw_SMW%20trunk%20sm-Photoroom.png"


# ---------------------------- Caches ----------------------------
# Cached HST number — refreshed on startup and on every PUT /pricing/config so
# that `_email_signature()` can include it without a DB round-trip.
_HST_CACHE: Dict[str, str] = {"value": ""}

# Cached branding per-tenant — populated on startup and on every PUT /tenants/{id}.
# Lets `_email_signature()` swap branding per tenant without async DB hits.
_BRANDING_CACHE: Dict[str, Dict[str, str]] = {}


# ---------------------------- Plans (for /api/pricing/plans) ----------------------------
PRICING_PLANS: Dict[str, Dict[str, object]] = {
    "core": {"name": "Core", "price": 39.00, "currency": "usd", "label": "Core (Monthly)"},
    "connect": {"name": "Connect", "price": 119.00, "currency": "usd", "label": "Connect (Monthly)"},
    "grow": {"name": "Grow", "price": 229.00, "currency": "usd", "label": "Grow (Monthly)"},
}
