"""Staff CRUD."""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from core.state import db
from core.security import get_current_user, _scope
from tenant import DEFAULT_TENANT_ID
from models import StaffIn


router = APIRouter()


@router.get("/staff")
async def list_staff(user: dict = Depends(get_current_user)):
    docs = await db.staff.find(_scope(user), {"_id": 0}).sort("name", 1).to_list(500)
    return docs


@router.post("/staff")
async def create_staff(body: StaffIn, user: dict = Depends(get_current_user)):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["tenant_id"] = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.staff.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.put("/staff/{sid}")
async def update_staff(sid: str, body: StaffIn, user: dict = Depends(get_current_user)):
    res = await db.staff.update_one({"id": sid, "owner_id": user["id"]}, {"$set": body.model_dump()})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return await db.staff.find_one({"id": sid}, {"_id": 0})


@router.delete("/staff/{sid}")
async def delete_staff(sid: str, user: dict = Depends(get_current_user)):
    res = await db.staff.delete_one({"id": sid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}
