"""Items (services / products) CRUD."""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from core.state import db
from core.security import get_current_user, _scope
from tenant import DEFAULT_TENANT_ID
from models import ItemIn


router = APIRouter()


@router.get("/items")
async def list_items(user: dict = Depends(get_current_user)):
    return await db.items.find(_scope(user), {"_id": 0}).sort("name", 1).to_list(2000)


@router.post("/items")
async def create_item(body: ItemIn, user: dict = Depends(get_current_user)):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["tenant_id"] = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.items.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.put("/items/{iid}")
async def update_item(iid: str, body: ItemIn, user: dict = Depends(get_current_user)):
    res = await db.items.update_one({"id": iid, "owner_id": user["id"]}, {"$set": body.model_dump()})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return await db.items.find_one({"id": iid}, {"_id": 0})


@router.delete("/items/{iid}")
async def delete_item(iid: str, user: dict = Depends(get_current_user)):
    res = await db.items.delete_one({"id": iid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}
