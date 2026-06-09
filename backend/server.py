from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import uuid
import logging
import secrets
import bcrypt
import jwt
import httpx
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Dict, Any

from fastapi import FastAPI, APIRouter, Request, Response, HTTPException, Depends, BackgroundTasks
from fastapi.responses import JSONResponse
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr

from emergentintegrations.payments.stripe.checkout import (
    StripeCheckout,
    CheckoutSessionResponse,
    CheckoutStatusResponse,
    CheckoutSessionRequest,
)

# ---------------------------- Mongo ----------------------------
mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

# ---------------------------- App ----------------------------
app = FastAPI(title="Simcoe Mobile Wash API")
api = APIRouter(prefix="/api")

JWT_ALGORITHM = "HS256"
JWT_SECRET = os.environ["JWT_SECRET"]
STRIPE_API_KEY = os.environ.get("STRIPE_API_KEY", "sk_test_emergent")

# ---------------------------- Pricing ----------------------------
PRICING_PLANS: Dict[str, Dict[str, Any]] = {
    "core": {"name": "Core", "price": 39.00, "currency": "usd", "label": "Core (Monthly)"},
    "connect": {"name": "Connect", "price": 119.00, "currency": "usd", "label": "Connect (Monthly)"},
    "grow": {"name": "Grow", "price": 229.00, "currency": "usd", "label": "Grow (Monthly)"},
}

# ---------------------------- Helpers ----------------------------
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))

def create_access_token(user_id: str, email: str) -> str:
    payload = {
        "sub": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=60 * 12),
        "type": "access",
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def create_refresh_token(user_id: str) -> str:
    payload = {
        "sub": user_id,
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
        "type": "refresh",
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def set_auth_cookies(response: Response, access: str, refresh: str):
    response.set_cookie("access_token", access, httponly=True, secure=True, samesite="none", max_age=60 * 60 * 12, path="/")
    response.set_cookie("refresh_token", refresh, httponly=True, secure=True, samesite="none", max_age=60 * 60 * 24 * 7, path="/")

def clear_auth_cookies(response: Response):
    response.delete_cookie("access_token", path="/")
    response.delete_cookie("refresh_token", path="/")

def serialize_user(doc: dict) -> dict:
    return {
        "id": doc["id"],
        "email": doc["email"],
        "name": doc.get("name", ""),
        "role": doc.get("role", "user"),
        "business_name": doc.get("business_name", ""),
        "plan": doc.get("plan", "core"),
        "created_at": doc.get("created_at"),
    }

async def get_current_user(request: Request) -> dict:
    token = request.cookies.get("access_token")
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        return user
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

async def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin only")
    return user

# ---------------------------- Models ----------------------------
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    name: str
    business_name: Optional[str] = ""

class LoginRequest(BaseModel):
    email: EmailStr
    password: str

class CustomerIn(BaseModel):
    name: str
    email: Optional[str] = ""
    phone: Optional[str] = ""
    address: Optional[str] = ""
    notes: Optional[str] = ""

class JobIn(BaseModel):
    title: str
    customer_id: str
    customer_name: Optional[str] = ""
    description: Optional[str] = ""
    scheduled_at: Optional[str] = None  # ISO date
    status: str = "scheduled"  # scheduled | in_progress | completed | cancelled
    price: float = 0.0
    address: Optional[str] = ""

class QuoteIn(BaseModel):
    customer_id: str
    customer_name: Optional[str] = ""
    title: str
    line_items: List[Dict[str, Any]] = []
    total: float = 0.0
    status: str = "draft"  # draft | sent | accepted | rejected
    notes: Optional[str] = ""

class InvoiceIn(BaseModel):
    customer_id: str
    customer_name: Optional[str] = ""
    job_id: Optional[str] = ""
    amount: float
    status: str = "unpaid"  # unpaid | paid | overdue
    due_date: Optional[str] = None
    notes: Optional[str] = ""

class CheckoutRequest(BaseModel):
    plan_id: str
    origin_url: str

class SmsRequest(BaseModel):
    to: str
    message: str

class EmailRequest(BaseModel):
    to: str
    subject: str
    body: str

# ---------------------------- Health ----------------------------
@api.get("/")
async def root():
    return {"message": "Simcoe Mobile Wash API"}

# ---------------------------- Auth ----------------------------
@api.post("/auth/register")
async def register(req: RegisterRequest, response: Response):
    email = req.email.lower().strip()
    existing = await db.users.find_one({"email": email})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    user_id = str(uuid.uuid4())
    doc = {
        "id": user_id,
        "email": email,
        "name": req.name,
        "business_name": req.business_name or "",
        "password_hash": hash_password(req.password),
        "role": "user",
        "plan": "core",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.users.insert_one(doc)
    access = create_access_token(user_id, email)
    refresh = create_refresh_token(user_id)
    set_auth_cookies(response, access, refresh)
    return {"user": serialize_user(doc), "access_token": access}

@api.post("/auth/login")
async def login(req: LoginRequest, response: Response):
    email = req.email.lower().strip()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(req.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    access = create_access_token(user["id"], email)
    refresh = create_refresh_token(user["id"])
    set_auth_cookies(response, access, refresh)
    return {"user": serialize_user(user), "access_token": access}

@api.post("/auth/logout")
async def logout(response: Response, _user: dict = Depends(get_current_user)):
    clear_auth_cookies(response)
    return {"ok": True}

@api.get("/auth/me")
async def me(user: dict = Depends(get_current_user)):
    return {"user": serialize_user(user)}

@api.post("/auth/refresh")
async def refresh_token(request: Request, response: Response):
    rt = request.cookies.get("refresh_token")
    if not rt:
        raise HTTPException(status_code=401, detail="No refresh token")
    try:
        payload = jwt.decode(rt, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        if payload.get("type") != "refresh":
            raise HTTPException(status_code=401, detail="Invalid token")
        user = await db.users.find_one({"id": payload["sub"]})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        access = create_access_token(user["id"], user["email"])
        response.set_cookie("access_token", access, httponly=True, secure=True, samesite="none", max_age=60 * 60 * 12, path="/")
        return {"ok": True}
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid refresh token")

# ---------------------------- Customers CRUD ----------------------------
@api.get("/customers")
async def list_customers(user: dict = Depends(get_current_user)):
    docs = await db.customers.find({"owner_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@api.post("/customers")
async def create_customer(body: CustomerIn, user: dict = Depends(get_current_user)):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.customers.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/customers/{customer_id}")
async def update_customer(customer_id: str, body: CustomerIn, user: dict = Depends(get_current_user)):
    res = await db.customers.update_one(
        {"id": customer_id, "owner_id": user["id"]},
        {"$set": body.model_dump()},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    doc = await db.customers.find_one({"id": customer_id}, {"_id": 0})
    return doc

@api.delete("/customers/{customer_id}")
async def delete_customer(customer_id: str, user: dict = Depends(get_current_user)):
    res = await db.customers.delete_one({"id": customer_id, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}

# ---------------------------- Jobs CRUD ----------------------------
@api.get("/jobs")
async def list_jobs(user: dict = Depends(get_current_user)):
    docs = await db.jobs.find({"owner_id": user["id"]}, {"_id": 0}).sort("scheduled_at", 1).to_list(1000)
    return docs

@api.post("/jobs")
async def create_job(body: JobIn, user: dict = Depends(get_current_user)):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.jobs.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/jobs/{job_id}")
async def update_job(job_id: str, body: JobIn, user: dict = Depends(get_current_user)):
    res = await db.jobs.update_one(
        {"id": job_id, "owner_id": user["id"]},
        {"$set": body.model_dump()},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return await db.jobs.find_one({"id": job_id}, {"_id": 0})

@api.delete("/jobs/{job_id}")
async def delete_job(job_id: str, user: dict = Depends(get_current_user)):
    res = await db.jobs.delete_one({"id": job_id, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}

# ---------------------------- Quotes ----------------------------
@api.get("/quotes")
async def list_quotes(user: dict = Depends(get_current_user)):
    return await db.quotes.find({"owner_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(1000)

@api.post("/quotes")
async def create_quote(body: QuoteIn, user: dict = Depends(get_current_user)):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.quotes.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/quotes/{qid}")
async def update_quote(qid: str, body: QuoteIn, user: dict = Depends(get_current_user)):
    res = await db.quotes.update_one({"id": qid, "owner_id": user["id"]}, {"$set": body.model_dump()})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return await db.quotes.find_one({"id": qid}, {"_id": 0})

@api.delete("/quotes/{qid}")
async def delete_quote(qid: str, user: dict = Depends(get_current_user)):
    res = await db.quotes.delete_one({"id": qid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}

# ---------------------------- Invoices ----------------------------
@api.get("/invoices")
async def list_invoices(user: dict = Depends(get_current_user)):
    return await db.invoices.find({"owner_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(1000)

@api.post("/invoices")
async def create_invoice(body: InvoiceIn, user: dict = Depends(get_current_user)):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.invoices.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/invoices/{iid}")
async def update_invoice(iid: str, body: InvoiceIn, user: dict = Depends(get_current_user)):
    res = await db.invoices.update_one({"id": iid, "owner_id": user["id"]}, {"$set": body.model_dump()})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return await db.invoices.find_one({"id": iid}, {"_id": 0})

@api.delete("/invoices/{iid}")
async def delete_invoice(iid: str, user: dict = Depends(get_current_user)):
    res = await db.invoices.delete_one({"id": iid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}

# ---------------------------- Dashboard ----------------------------
@api.get("/dashboard/overview")
async def dashboard_overview(user: dict = Depends(get_current_user)):
    customers = await db.customers.count_documents({"owner_id": user["id"]})
    jobs_total = await db.jobs.count_documents({"owner_id": user["id"]})
    jobs_upcoming = await db.jobs.count_documents({"owner_id": user["id"], "status": "scheduled"})
    jobs_completed = await db.jobs.count_documents({"owner_id": user["id"], "status": "completed"})

    invoices = await db.invoices.find({"owner_id": user["id"]}, {"_id": 0}).to_list(2000)
    revenue_paid = sum(float(i.get("amount", 0)) for i in invoices if i.get("status") == "paid")
    revenue_outstanding = sum(float(i.get("amount", 0)) for i in invoices if i.get("status") in ("unpaid", "overdue"))

    # last 6 month revenue
    now = datetime.now(timezone.utc)
    series = []
    for i in range(5, -1, -1):
        month_start = (now.replace(day=1) - timedelta(days=30 * i)).replace(day=1)
        label = month_start.strftime("%b")
        amt = 0.0
        for inv in invoices:
            if inv.get("status") != "paid":
                continue
            ca = inv.get("created_at", "")
            if isinstance(ca, str) and ca.startswith(month_start.strftime("%Y-%m")):
                amt += float(inv.get("amount", 0))
        series.append({"month": label, "revenue": round(amt, 2)})

    upcoming = await db.jobs.find(
        {"owner_id": user["id"], "status": "scheduled"}, {"_id": 0}
    ).sort("scheduled_at", 1).to_list(5)

    return {
        "stats": {
            "customers": customers,
            "jobs_total": jobs_total,
            "jobs_upcoming": jobs_upcoming,
            "jobs_completed": jobs_completed,
            "revenue_paid": round(revenue_paid, 2),
            "revenue_outstanding": round(revenue_outstanding, 2),
        },
        "revenue_series": series,
        "upcoming_jobs": upcoming,
    }

# ---------------------------- Pricing & Stripe ----------------------------
@api.get("/pricing/plans")
async def get_plans():
    return [{"id": k, **v} for k, v in PRICING_PLANS.items()]

@api.post("/payments/checkout")
async def create_checkout(req: CheckoutRequest, request: Request, user: dict = Depends(get_current_user)):
    if req.plan_id not in PRICING_PLANS:
        raise HTTPException(status_code=400, detail="Invalid plan")
    plan = PRICING_PLANS[req.plan_id]

    host_url = str(request.base_url).rstrip("/")
    webhook_url = f"{host_url}/api/webhook/stripe"
    sc = StripeCheckout(api_key=STRIPE_API_KEY, webhook_url=webhook_url)

    success_url = f"{req.origin_url.rstrip('/')}/dashboard/billing?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{req.origin_url.rstrip('/')}/dashboard/billing"

    ckreq = CheckoutSessionRequest(
        amount=float(plan["price"]),
        currency=plan["currency"],
        success_url=success_url,
        cancel_url=cancel_url,
        metadata={"user_id": user["id"], "plan_id": req.plan_id, "email": user["email"]},
    )
    session: CheckoutSessionResponse = await sc.create_checkout_session(ckreq)

    await db.payment_transactions.insert_one({
        "id": str(uuid.uuid4()),
        "session_id": session.session_id,
        "user_id": user["id"],
        "email": user["email"],
        "plan_id": req.plan_id,
        "amount": float(plan["price"]),
        "currency": plan["currency"],
        "status": "initiated",
        "payment_status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    })

    return {"url": session.url, "session_id": session.session_id}

@api.get("/payments/status/{session_id}")
async def payment_status(session_id: str, request: Request, user: dict = Depends(get_current_user)):
    host_url = str(request.base_url).rstrip("/")
    sc = StripeCheckout(api_key=STRIPE_API_KEY, webhook_url=f"{host_url}/api/webhook/stripe")
    status: CheckoutStatusResponse = await sc.get_checkout_status(session_id)

    txn = await db.payment_transactions.find_one({"session_id": session_id})
    if txn and txn.get("payment_status") != "paid" and status.payment_status == "paid":
        await db.payment_transactions.update_one(
            {"session_id": session_id},
            {"$set": {"payment_status": status.payment_status, "status": status.status}},
        )
        # upgrade user plan
        plan_id = txn.get("plan_id")
        if plan_id in PRICING_PLANS:
            await db.users.update_one({"id": user["id"]}, {"$set": {"plan": plan_id}})

    return {
        "status": status.status,
        "payment_status": status.payment_status,
        "amount_total": status.amount_total,
        "currency": status.currency,
        "metadata": status.metadata,
    }

@api.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    body = await request.body()
    sc = StripeCheckout(api_key=STRIPE_API_KEY, webhook_url="")
    try:
        evt = await sc.handle_webhook(body, request.headers.get("Stripe-Signature"))
        if evt.payment_status == "paid":
            await db.payment_transactions.update_one(
                {"session_id": evt.session_id},
                {"$set": {"payment_status": "paid", "status": "complete"}},
            )
    except Exception as e:
        logging.warning(f"Stripe webhook error: {e}")
    return JSONResponse({"received": True})

# ---------------------------- Twilio SMS ----------------------------
@api.post("/notifications/sms")
async def send_sms(req: SmsRequest, _user: dict = Depends(get_current_user)):
    sid = os.environ.get("TWILIO_ACCOUNT_SID", "")
    token = os.environ.get("TWILIO_AUTH_TOKEN", "")
    from_num = os.environ.get("TWILIO_FROM_NUMBER", "")
    if not (sid and token and from_num):
        return {"ok": False, "queued": True, "message": "Twilio not configured. Add TWILIO_* env vars to enable."}
    try:
        from twilio.rest import Client as TwilioClient
        tc = TwilioClient(sid, token)
        msg = tc.messages.create(body=req.message, from_=from_num, to=req.to)
        return {"ok": True, "sid": msg.sid}
    except Exception as e:
        logging.error(f"Twilio error: {e}")
        raise HTTPException(status_code=500, detail=f"SMS failed: {e}")

# ---------------------------- Office 365 Email ----------------------------
async def _ms_graph_token() -> Optional[str]:
    tenant = os.environ.get("MS_TENANT_ID", "")
    cid = os.environ.get("MS_CLIENT_ID", "")
    secret = os.environ.get("MS_CLIENT_SECRET", "")
    if not (tenant and cid and secret):
        return None
    url = f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"
    data = {
        "client_id": cid,
        "client_secret": secret,
        "scope": "https://graph.microsoft.com/.default",
        "grant_type": "client_credentials",
    }
    async with httpx.AsyncClient(timeout=15) as cx:
        r = await cx.post(url, data=data)
        r.raise_for_status()
        return r.json().get("access_token")

@api.post("/notifications/email")
async def send_email(req: EmailRequest, _user: dict = Depends(get_current_user)):
    from_addr = os.environ.get("MS_FROM_ADDRESS", "")
    token = await _ms_graph_token()
    if not (token and from_addr):
        return {"ok": False, "queued": True, "message": "Microsoft Graph not configured. Add MS_* env vars to enable."}
    try:
        async with httpx.AsyncClient(timeout=15) as cx:
            r = await cx.post(
                f"https://graph.microsoft.com/v1.0/users/{from_addr}/sendMail",
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                json={
                    "message": {
                        "subject": req.subject,
                        "body": {"contentType": "HTML", "content": req.body},
                        "toRecipients": [{"emailAddress": {"address": req.to}}],
                    },
                    "saveToSentItems": False,
                },
            )
            r.raise_for_status()
        return {"ok": True}
    except Exception as e:
        logging.error(f"MS Graph email error: {e}")
        raise HTTPException(status_code=500, detail=f"Email failed: {e}")

# ---------------------------- Public: Demo request ----------------------------
class DemoRequestIn(BaseModel):
    name: str
    email: EmailStr
    phone: Optional[str] = ""
    business_name: Optional[str] = ""
    message: Optional[str] = ""

# ---------------------------- Quote Pricing Config ----------------------------
# Each service has a `unit`: "sqft" | "linear_ft" | "none"
# Tiers use field `max_sqft` (legacy name) but semantically = "max value of unit".
DEFAULT_SERVICES: List[Dict[str, Any]] = [
    {"key": "house_washing",    "label": "House Washing",     "icon": "home",     "unit": "sqft",      "pricing_mode": "tiers", "price_per_sqft": 0.20, "fixed_price": 240.0,
     "tiers": [
         {"label": "Small House",  "max_sqft": 1200, "price": 240.0},
         {"label": "Medium House", "max_sqft": 1800, "price": 360.0},
         {"label": "Large House",  "max_sqft": 2500, "price": 500.0},
         {"label": "XL House",     "max_sqft": 2999, "price": 599.80},
         {"label": "XXL House",    "max_sqft": 3999, "price": 799.80},
     ]},
    {"key": "gutter_cleaning",  "label": "Gutter Cleaning",   "icon": "droplets", "unit": "linear_ft", "pricing_mode": "tiers", "price_per_sqft": 1.50, "fixed_price": 150.0,
     "tiers": [
         {"label": "Up to 80 ft",   "max_sqft": 80,  "price": 150.0},
         {"label": "81 – 120 ft",   "max_sqft": 120, "price": 200.0},
         {"label": "121 – 160 ft",  "max_sqft": 160, "price": 260.0},
         {"label": "161 – 220 ft",  "max_sqft": 220, "price": 320.0},
         {"label": "221+ ft",       "max_sqft": 9999, "price": 400.0},
     ]},
    {"key": "window_cleaning",  "label": "Window Cleaning",   "icon": "sparkles", "unit": "sqft",      "pricing_mode": "tiers", "price_per_sqft": 0.08, "fixed_price": 180.0,
     "tiers": [
         {"label": "Small House",  "max_sqft": 1200, "price": 180.0},
         {"label": "Medium House", "max_sqft": 1800, "price": 240.0},
         {"label": "Large House",  "max_sqft": 2500, "price": 320.0},
         {"label": "XL House",     "max_sqft": 2999, "price": 400.0},
         {"label": "XXL House",    "max_sqft": 3999, "price": 520.0},
     ]},
    {"key": "roof_cleaning",    "label": "Roof Cleaning",     "icon": "home",     "unit": "sqft",      "pricing_mode": "tiers", "price_per_sqft": 0.30, "fixed_price": 350.0,
     "tiers": [
         {"label": "Small House",  "max_sqft": 1200, "price": 350.0},
         {"label": "Medium House", "max_sqft": 1800, "price": 500.0},
         {"label": "Large House",  "max_sqft": 2500, "price": 680.0},
         {"label": "XL House",     "max_sqft": 2999, "price": 820.0},
         {"label": "XXL House",    "max_sqft": 3999, "price": 1050.0},
     ]},
    {"key": "concrete_cleaning","label": "Concrete / Driveway","icon": "square",  "unit": "sqft",      "pricing_mode": "tiers", "price_per_sqft": 0.15, "fixed_price": 200.0,
     "tiers": [
         {"label": "Small drive (<600 sqft)",   "max_sqft": 600,  "price": 200.0},
         {"label": "Medium drive (600-1000)",   "max_sqft": 1000, "price": 280.0},
         {"label": "Large drive (1000-1600)",   "max_sqft": 1600, "price": 360.0},
         {"label": "XL drive (1600+)",          "max_sqft": 9999, "price": 440.0},
     ]},
    {"key": "dryer_vent",       "label": "Dryer Vent Cleaning","icon": "wind",    "unit": "none",      "pricing_mode": "fixed", "price_per_sqft": 0.0,  "fixed_price": 89.0,
     "tiers": []},
    {"key": "deck_cleaning",    "label": "Deck Cleaning",     "icon": "trees",    "unit": "sqft",      "pricing_mode": "tiers", "price_per_sqft": 0.85, "fixed_price": 220.0,
     "tiers": [
         {"label": "Small Deck (<300 sqft)",     "max_sqft": 300,  "price": 220.0},
         {"label": "Medium Deck (300-600 sqft)", "max_sqft": 600,  "price": 360.0},
         {"label": "Large Deck (600+ sqft)",     "max_sqft": 9999, "price": 520.0},
     ]},
    {"key": "fence_cleaning",   "label": "Fence Cleaning",    "icon": "fence",    "unit": "linear_ft", "pricing_mode": "tiers", "price_per_sqft": 2.50, "fixed_price": 280.0,
     "tiers": [
         {"label": "Up to 50 ft",   "max_sqft": 50,  "price": 180.0},
         {"label": "51 – 100 ft",   "max_sqft": 100, "price": 280.0},
         {"label": "101 – 200 ft",  "max_sqft": 200, "price": 420.0},
         {"label": "201+ ft",       "max_sqft": 9999, "price": 600.0},
     ]},
]

# Sensible unit fallbacks for migration of existing docs missing the field
SERVICE_UNIT_FALLBACKS = {s["key"]: s["unit"] for s in DEFAULT_SERVICES}

DEFAULT_BUNDLES: List[Dict[str, Any]] = [
    {"key": "house_window", "label": "House + Window Cleaning",
     "service_keys": ["house_washing", "window_cleaning"],
     "discount_type": "percent", "discount_value": 10.0, "badge": ""},
    {"key": "house_window_gutter", "label": "House, Window + Gutters",
     "service_keys": ["house_washing", "window_cleaning", "gutter_cleaning"],
     "discount_type": "percent", "discount_value": 12.0, "badge": "Most Popular"},
    {"key": "exterior_complete", "label": "Complete Exterior Package",
     "service_keys": ["house_washing", "window_cleaning", "gutter_cleaning", "dryer_vent"],
     "discount_type": "percent", "discount_value": 8.0, "badge": "Best Value"},
    {"key": "house_concrete", "label": "House + Concrete Refresh",
     "service_keys": ["house_washing", "concrete_cleaning"],
     "discount_type": "percent", "discount_value": 10.0, "badge": ""},
]

DEFAULT_PRICING_DOC = {
    "id": "default",
    "currency": "CAD",
    "tax_rate": 0.13,
    "min_quote": 240.0,
    "services": DEFAULT_SERVICES,
    "bundles": DEFAULT_BUNDLES,
}

async def get_pricing_doc() -> Dict[str, Any]:
    doc = await db.pricing_config.find_one({"id": "default"}, {"_id": 0})
    if not doc:
        await db.pricing_config.insert_one(dict(DEFAULT_PRICING_DOC))
        return dict(DEFAULT_PRICING_DOC)
    # Migration: seed bundles if missing
    if "bundles" not in doc:
        await db.pricing_config.update_one(
            {"id": "default"},
            {"$set": {"bundles": DEFAULT_BUNDLES}},
        )
        doc["bundles"] = DEFAULT_BUNDLES
    # Migration: per-service units (schema v2). Triggers when 'unit' missing OR a linear_ft service has stale tiers.
    services = doc.get("services") or []
    def _needs_lf_reseed(s):
        if s.get("unit") != "linear_ft":
            return False
        tiers = s.get("tiers") or []
        return (not tiers) or any(int(t.get("max_sqft") or 0) > 500 for t in tiers)

    needs_migration = bool(services) and (
        any("unit" not in s for s in services) or any(_needs_lf_reseed(s) for s in services)
    )
    if needs_migration:
        default_by_key = {s["key"]: s for s in DEFAULT_SERVICES}
        for s in services:
            if "unit" not in s:
                s["unit"] = SERVICE_UNIT_FALLBACKS.get(s["key"], "sqft")
            if _needs_lf_reseed(s):
                fresh = default_by_key.get(s["key"])
                if fresh and fresh.get("tiers"):
                    s["tiers"] = list(fresh["tiers"])
                    s["price_per_sqft"] = fresh.get("price_per_sqft", s.get("price_per_sqft", 0))
                    s["pricing_mode"] = "tiers"
        await db.pricing_config.update_one(
            {"id": "default"},
            {"$set": {"services": services}},
        )
        doc["services"] = services
    return doc

def compute_service_price(service: Dict[str, Any], qty: int) -> float:
    """qty = sqft or linear feet, depending on service.unit. Ignored for fixed-priced services."""
    mode = service.get("pricing_mode", "tiers")
    if mode == "fixed":
        return float(service.get("fixed_price") or 0)
    # For non-fixed services, qty == 0 means no measurement → no charge yet
    if qty <= 0:
        return 0.0
    if mode == "sqft":
        return round(float(service.get("price_per_sqft") or 0) * qty, 2)
    # tiers — field name is `max_sqft` for legacy, but actually = max value of the service unit
    tiers = sorted(service.get("tiers") or [], key=lambda t: int(t.get("max_sqft") or 0))
    for t in tiers:
        if qty <= int(t.get("max_sqft", 0)):
            return float(t.get("price") or 0)
    if tiers:
        return float(tiers[-1].get("price") or 0)
    rate = float(service.get("price_per_sqft") or 0)
    return round(rate * qty, 2) if rate > 0 else 0.0

@api.get("/pricing/config")
async def get_pricing_config():
    return await get_pricing_doc()

@api.put("/pricing/config")
async def update_pricing_config(payload: Dict[str, Any], user: dict = Depends(require_admin)):
    allowed = {k: v for k, v in payload.items() if k in {"currency", "tax_rate", "min_quote", "services", "bundles"}}

    # Validate bundle service_keys reference real services
    if "bundles" in allowed and allowed["bundles"]:
        services_list = allowed.get("services")
        if services_list is None:
            current = await db.pricing_config.find_one({"id": "default"}, {"services": 1}) or {}
            services_list = current.get("services", DEFAULT_SERVICES)
        valid_keys = {s["key"] for s in services_list}
        for b in allowed["bundles"]:
            unknown = [k for k in (b.get("service_keys") or []) if k not in valid_keys]
            if unknown:
                raise HTTPException(status_code=400, detail=f"Bundle '{b.get('label', b.get('key'))}' references unknown service keys: {unknown}")

    await db.pricing_config.update_one({"id": "default"}, {"$set": allowed}, upsert=True)
    return await get_pricing_doc()


def apply_bundle_discount(subtotal: float, bundle: Optional[Dict[str, Any]]) -> tuple:
    """Returns (discount_amount, discounted_subtotal)."""
    if not bundle:
        return 0.0, subtotal
    dtype = (bundle.get("discount_type") or "percent").lower()
    value = float(bundle.get("discount_value") or 0)
    if dtype == "percent":
        disc = round(subtotal * (value / 100.0), 2)
    else:
        disc = round(value, 2)
    disc = min(disc, subtotal)
    return disc, round(subtotal - disc, 2)


def find_bundle(pricing: Dict[str, Any], key: Optional[str]) -> Optional[Dict[str, Any]]:
    if not key:
        return None
    for b in (pricing.get("bundles") or []):
        if b.get("key") == key:
            return b
    return None

# ---------------------------- Public Quote Submission ----------------------------
class ResidentialQuoteIn(BaseModel):
    services: List[str]
    sqft: Optional[int] = Field(default=None, ge=0, le=20000)  # legacy global field
    measurements: Optional[Dict[str, int]] = None  # per-service qty (sqft or linear ft)
    bundle_key: Optional[str] = None
    first_name: str
    last_name: str
    email: EmailStr
    phone: str
    street_address: str
    city: str
    postal_code: str
    email_ok: bool = True
    notes: Optional[str] = ""

class CommercialQuoteIn(BaseModel):
    services: List[str]
    company_name: str
    building_sqft: Optional[int] = 0
    frequency: Optional[str] = "one-time"  # one-time | weekly | bi-weekly | monthly
    first_name: str
    last_name: str
    email: EmailStr
    phone: str
    street_address: str
    city: str
    postal_code: str
    notes: Optional[str] = ""

async def _send_owner_email(subject: str, html_body: str) -> Dict[str, Any]:
    """Best-effort owner notification. Returns status; never raises."""
    owner = os.environ.get("MS_FROM_ADDRESS") or os.environ.get("ADMIN_EMAIL", "")
    token = await _ms_graph_token()
    if not (owner and token and os.environ.get("MS_FROM_ADDRESS")):
        return {"ok": False, "queued": True, "reason": "MS Graph not configured"}
    try:
        async with httpx.AsyncClient(timeout=15) as cx:
            r = await cx.post(
                f"https://graph.microsoft.com/v1.0/users/{os.environ['MS_FROM_ADDRESS']}/sendMail",
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                json={
                    "message": {
                        "subject": subject,
                        "body": {"contentType": "HTML", "content": html_body},
                        "toRecipients": [{"emailAddress": {"address": owner}}],
                    },
                    "saveToSentItems": True,
                },
            )
            r.raise_for_status()
        return {"ok": True}
    except Exception as e:
        logging.warning(f"Owner notify email failed: {e}")
        return {"ok": False, "queued": True, "reason": str(e)}

def _quote_html(title: str, fields: List[tuple], line_items: Optional[List[Dict[str, Any]]] = None, total: Optional[float] = None) -> str:
    rows = "".join(f"<tr><td style='padding:6px 12px;color:#4B5563'>{k}</td><td style='padding:6px 12px;font-weight:600;color:#0A192F'>{v}</td></tr>" for k, v in fields)
    items_html = ""
    if line_items:
        items_html += "<h3 style='margin-top:24px;color:#0A192F'>Quoted services</h3><table style='border-collapse:collapse;width:100%'>"
        for it in line_items:
            items_html += f"<tr><td style='padding:6px 12px;border-top:1px solid #E2E8F0'>{it['label']}</td><td style='padding:6px 12px;border-top:1px solid #E2E8F0;text-align:right;font-weight:600'>${it['price']:.2f}</td></tr>"
        if total is not None:
            items_html += f"<tr><td style='padding:10px 12px;border-top:2px solid #0A192F;font-weight:700'>Estimated total (before tax)</td><td style='padding:10px 12px;border-top:2px solid #0A192F;text-align:right;font-weight:800;color:#FF7139'>${total:.2f}</td></tr>"
        items_html += "</table>"
    return f"""
    <div style="font-family:Arial,sans-serif;color:#0A192F">
      <h2 style="color:#FF7139;margin:0 0 8px">{title}</h2>
      <p style="color:#4B5563;margin:0 0 18px">New quote request from the Simcoe Mobile Wash website.</p>
      <table style="border-collapse:collapse">{rows}</table>
      {items_html}
    </div>
    """

@api.post("/public/quote/residential")
async def submit_residential_quote(req: ResidentialQuoteIn, background: BackgroundTasks):
    pricing = await get_pricing_doc()
    services_by_key = {s["key"]: s for s in pricing.get("services", [])}
    measurements = dict(req.measurements or {})
    legacy_sqft = int(req.sqft) if req.sqft is not None else 0
    line_items = []
    measurements_out = {}
    for k in req.services:
        s = services_by_key.get(k)
        if not s:
            continue
        unit = s.get("unit", "sqft")
        if unit == "none":
            qty = 0
        else:
            qty = int(measurements.get(k) or 0)
            # Fallback to legacy global sqft for sqft-unit services if no per-service value was sent
            if qty == 0 and unit == "sqft" and legacy_sqft:
                qty = legacy_sqft
        price = compute_service_price(s, qty)
        line_items.append({"key": k, "label": s["label"], "unit": unit, "qty": qty, "price": round(price, 2)})
        measurements_out[k] = qty
    subtotal = sum(li["price"] for li in line_items)

    # Enforce minimum quote BEFORE discount so the saving is always real
    if line_items:
        subtotal = max(subtotal, float(pricing.get("min_quote") or 0))

    # Bundle discount if applicable + bundle services fully covered by selection
    bundle = find_bundle(pricing, req.bundle_key) if req.bundle_key else None
    bundle_valid = False
    discount = 0.0
    if bundle:
        needed = set(bundle.get("service_keys") or [])
        chosen = set(req.services)
        if needed.issubset(chosen) and needed:
            bundle_valid = True
            discount, subtotal = apply_bundle_discount(subtotal, bundle)

    tax = round(subtotal * float(pricing.get("tax_rate") or 0), 2)
    total = round(subtotal + tax, 2)

    lead_doc = {
        "id": str(uuid.uuid4()),
        "type": "residential",
        "status": "new",
        "name": f"{req.first_name} {req.last_name}".strip(),
        "email": req.email,
        "phone": req.phone,
        "business_name": "",
        "address": f"{req.street_address}, {req.city}, {req.postal_code}",
        "city": req.city,
        "sqft": legacy_sqft,
        "measurements": measurements_out,
        "services": req.services,
        "bundle_key": bundle.get("key") if bundle_valid else None,
        "bundle_label": bundle.get("label") if bundle_valid else None,
        "discount": round(discount, 2),
        "line_items": line_items,
        "subtotal": round(subtotal, 2),
        "tax": tax,
        "total": total,
        "email_ok": req.email_ok,
        "message": req.notes or "",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.demo_requests.insert_one(lead_doc)

    # fire-and-forget owner email
    measurement_lines = ", ".join(
        f"{li['label']}: {li['qty']} {li['unit']}" for li in line_items if li.get("unit") != "none"
    ) or "—"
    fields = [
        ("Name", lead_doc["name"]),
        ("Email", req.email),
        ("Phone", req.phone),
        ("Address", lead_doc["address"]),
        ("Measurements", measurement_lines),
        ("Email consent", "Yes" if req.email_ok else "No"),
        ("Notes", req.notes or "—"),
    ]
    background.add_task(
        _send_owner_email,
        f"New residential quote — ${total:.2f} ({lead_doc['name']})",
        _quote_html("Residential quote request", fields, line_items, total),
    )

    return {
        "ok": True,
        "id": lead_doc["id"],
        "line_items": line_items,
        "measurements": measurements_out,
        "bundle_key": lead_doc["bundle_key"],
        "bundle_label": lead_doc["bundle_label"],
        "discount": lead_doc["discount"],
        "subtotal": round(subtotal, 2),
        "tax": tax,
        "total": total,
        "currency": pricing.get("currency", "CAD"),
    }

@api.post("/public/quote/commercial")
async def submit_commercial_quote(req: CommercialQuoteIn, background: BackgroundTasks):
    pricing = await get_pricing_doc()
    services_labels = {s["key"]: s["label"] for s in pricing.get("services", [])}
    selected_labels = [services_labels.get(k, k) for k in req.services]
    lead_doc = {
        "id": str(uuid.uuid4()),
        "type": "commercial",
        "status": "new",
        "name": f"{req.first_name} {req.last_name}".strip(),
        "email": req.email,
        "phone": req.phone,
        "business_name": req.company_name,
        "address": f"{req.street_address}, {req.city}, {req.postal_code}",
        "city": req.city,
        "building_sqft": req.building_sqft or 0,
        "frequency": req.frequency,
        "services": req.services,
        "service_labels": selected_labels,
        "message": req.notes or "",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.demo_requests.insert_one(lead_doc)

    fields = [
        ("Company", req.company_name),
        ("Contact", lead_doc["name"]),
        ("Email", req.email),
        ("Phone", req.phone),
        ("Address", lead_doc["address"]),
        ("Building sqft", str(req.building_sqft or "—")),
        ("Frequency", req.frequency or "—"),
        ("Services", ", ".join(selected_labels) or "—"),
        ("Notes", req.notes or "—"),
    ]
    background.add_task(
        _send_owner_email,
        f"New commercial quote request — {req.company_name}",
        _quote_html("Commercial quote request", fields),
    )

    return {"ok": True, "id": lead_doc["id"]}

@api.post("/public/demo-request")
async def demo_request(body: DemoRequestIn):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    doc["status"] = "new"
    await db.demo_requests.insert_one(doc)
    doc.pop("_id", None)
    return {"ok": True, "id": doc["id"]}

# ---------------------------- Admin: Leads ----------------------------
@api.get("/leads")
async def list_leads(user: dict = Depends(get_current_user)):
    docs = await db.demo_requests.find({}, {"_id": 0}).sort("created_at", -1).to_list(2000)
    return docs

@api.patch("/leads/{lead_id}")
async def update_lead(lead_id: str, payload: Dict[str, Any], user: dict = Depends(get_current_user)):
    allowed = {k: v for k, v in payload.items() if k in {"status", "notes"}}
    res = await db.demo_requests.update_one({"id": lead_id}, {"$set": allowed})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Lead not found")
    return await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})

@api.delete("/leads/{lead_id}")
async def delete_lead(lead_id: str, user: dict = Depends(get_current_user)):
    res = await db.demo_requests.delete_one({"id": lead_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Lead not found")
    return {"ok": True}

# ---------------------------- Include router & CORS ----------------------------
app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.environ.get("FRONTEND_URL", "http://localhost:3000")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

# ---------------------------- Startup ----------------------------
@app.on_event("startup")
async def startup():
    await db.users.create_index("email", unique=True)
    await db.customers.create_index([("owner_id", 1)])
    await db.jobs.create_index([("owner_id", 1)])
    await db.quotes.create_index([("owner_id", 1)])
    await db.invoices.create_index([("owner_id", 1)])

    admin_email = os.environ.get("ADMIN_EMAIL", "admin@bluecollariq.com")
    admin_password = os.environ.get("ADMIN_PASSWORD", "Admin@12345")

    # Migrate any existing admin to current ADMIN_EMAIL (rename + reset password)
    other_admin = await db.users.find_one({"role": "admin", "email": {"$ne": admin_email}})
    if other_admin:
        try:
            await db.users.update_one(
                {"id": other_admin["id"]},
                {"$set": {"email": admin_email, "password_hash": hash_password(admin_password)}},
            )
        except Exception as e:
            logging.warning(f"Admin email migration skipped: {e}")

    existing = await db.users.find_one({"email": admin_email})
    if not existing:
        await db.users.insert_one({
            "id": str(uuid.uuid4()),
            "email": admin_email,
            "password_hash": hash_password(admin_password),
            "name": "Owner",
            "business_name": "Simcoe Mobile Wash",
            "role": "admin",
            "plan": "grow",
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
    elif not verify_password(admin_password, existing["password_hash"]):
        await db.users.update_one(
            {"email": admin_email},
            {"$set": {"password_hash": hash_password(admin_password)}},
        )
    # Keep admin profile fields in sync with current brand
    await db.users.update_one(
        {"email": admin_email},
        {"$set": {"name": "Owner", "business_name": "Simcoe Mobile Wash", "role": "admin"}},
    )

@app.on_event("shutdown")
async def shutdown():
    client.close()
