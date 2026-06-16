"""Partner referral CRUD + public lookup."""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from core.state import db
from core.security import get_current_user, require_admin, _scope
from tenant import DEFAULT_TENANT_ID
from models import PartnerIn


router = APIRouter()


def _slugify(s: str) -> str:
    out = "".join(c if c.isalnum() else "-" for c in (s or "").lower()).strip("-")
    while "--" in out:
        out = out.replace("--", "-")
    return out


@router.get("/public/partners/{slug}")
async def public_get_partner(slug: str):
    """Public lookup so the /partners/:slug rate card page can resolve a partner without auth."""
    p = await db.partners.find_one({"slug": slug, "active": True}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Partner not found")
    return {"slug": p.get("slug"), "name": p.get("name", ""), "role": p.get("role", "Real Estate Agent")}


@router.get("/partners")
async def list_partners(user: dict = Depends(get_current_user)):
    docs = await db.partners.find(_scope(user), {"_id": 0}).sort("name", 1).to_list(500)
    tid = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    out = []
    for d in docs:
        lead_count = await db.demo_requests.count_documents({"tenant_id": tid, "referral_slug": d.get("slug")})
        out.append({**d, "lead_count": lead_count})
    return out


@router.post("/partners")
async def create_partner(body: PartnerIn, user: dict = Depends(require_admin)):
    slug = _slugify(body.slug or body.name)
    if not slug:
        raise HTTPException(status_code=400, detail="slug is required")
    tid = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    if await db.partners.find_one({"slug": slug, "tenant_id": tid}):
        raise HTTPException(status_code=409, detail=f"Partner '{slug}' already exists")
    doc = body.model_dump()
    doc["slug"] = slug
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["tenant_id"] = tid
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.partners.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.put("/partners/{pid}")
async def update_partner(pid: str, body: PartnerIn, user: dict = Depends(require_admin)):
    update = body.model_dump()
    update["slug"] = _slugify(update["slug"] or update["name"])
    if not update["slug"]:
        raise HTTPException(status_code=400, detail="slug is required")
    res = await db.partners.update_one(
        {"id": pid, "owner_id": user["id"]},
        {"$set": update},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Partner not found")
    return await db.partners.find_one({"id": pid}, {"_id": 0})


@router.delete("/partners/{pid}")
async def delete_partner(pid: str, user: dict = Depends(require_admin)):
    res = await db.partners.delete_one({"id": pid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Partner not found")
    return {"ok": True}
