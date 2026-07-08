"""Scoop It pricing — shared by the public/admin pricing endpoints (server.py)
and the admin phone-quote calculator (routes/phone_quote.py).

Billing model (per owner): there is NO per-visit billing for recurring plans —
recurring service is always billed monthly using the annualized formula:
    weekly    = per-visit × 52 ÷ 12
    bi-weekly = per-visit × 26 ÷ 12
One-time deep cleans are a flat price.
"""
from core.state import db

SCOOPIT_PRICING_DEFAULTS = {
    "id": "scoopit",
    "frequencies": {
        "weekly": {"base": 25.0, "per_extra_dog": 5.0, "visits_per_year": 52},
        "biweekly": {"base": 28.0, "per_extra_dog": 5.0, "visits_per_year": 26},
        "onetime": {"base": 100.0, "per_extra_dog": 15.0, "visits_per_year": 0},
    },
    "addons": {"deodorize": 10.0, "takeaway": 5.0},
}


async def get_scoopit_pricing_doc() -> dict:
    doc = await db.pricing_config.find_one({"id": "scoopit"}, {"_id": 0})
    if not doc:
        await db.pricing_config.insert_one(dict(SCOOPIT_PRICING_DEFAULTS))
        doc = dict(SCOOPIT_PRICING_DEFAULTS)
    doc.pop("_id", None)
    # Migrate pre-annualized docs (visits_per_month -> visits_per_year)
    freqs = doc.get("frequencies") or {}
    if any("visits_per_year" not in (freqs.get(k) or {}) for k in ("weekly", "biweekly", "onetime")):
        for k, default_vpy in (("weekly", 52), ("biweekly", 26), ("onetime", 0)):
            f = freqs.setdefault(k, dict(SCOOPIT_PRICING_DEFAULTS["frequencies"][k]))
            f["visits_per_year"] = default_vpy
            f.pop("visits_per_month", None)
        await db.pricing_config.update_one({"id": "scoopit"}, {"$set": {"frequencies": freqs}})
        doc["frequencies"] = freqs
    return doc


def fmt_price(n: float) -> str:
    s = f"{float(n):.2f}"
    return s[:-3] if s.endswith(".00") else s


async def scoopit_compute(dogs: int, frequency: str, deodorize: bool, take_away: bool) -> dict:
    """Compute a Scoop It quote from the live pricing config.
    Recurring plans are monthly-billed only; one-time is a flat price."""
    cfg = await get_scoopit_pricing_doc()
    f = (cfg.get("frequencies") or {}).get(frequency) or {}
    addons = cfg.get("addons") or {}
    dogs = max(1, int(dogs or 1))
    per_visit = float(f.get("base") or 0) + (dogs - 1) * float(f.get("per_extra_dog") or 0)
    if deodorize:
        per_visit += float(addons.get("deodorize") or 0)
    if take_away:
        per_visit += float(addons.get("takeaway") or 0)
    per_visit = round(per_visit, 2)
    vpy = int(f.get("visits_per_year") or 0)
    if frequency == "onetime" or vpy <= 0:
        return {
            "dogs": dogs, "per_visit": per_visit, "monthly_total": 0.0,
            "visits_per_month": 0, "billing_preference": "one_time",
            "headline": f"${fmt_price(per_visit)} one-time",
        }
    monthly = round(per_visit * vpy / 12, 2)
    vpm = round(vpy / 12, 1)
    return {
        "dogs": dogs, "per_visit": per_visit, "monthly_total": monthly,
        "visits_per_month": vpm, "billing_preference": "monthly",
        "headline": f"${fmt_price(monthly)}/month (~{vpm} visits)",
    }
