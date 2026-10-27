"""Centralized Pydantic input models. Routes import from here."""
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field, EmailStr


# ---------------------------- Auth ----------------------------
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    name: str
    business_name: Optional[str] = ""


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


# ---------------------------- Address / Contact ----------------------------
class Address(BaseModel):
    label: Optional[str] = ""
    street: Optional[str] = ""
    suite: Optional[str] = ""
    city: Optional[str] = ""
    postal_code: Optional[str] = ""
    province: Optional[str] = ""
    access_code: Optional[str] = ""
    notes: Optional[str] = ""


class ContactPerson(BaseModel):
    name: Optional[str] = ""
    role: Optional[str] = ""
    email: Optional[str] = ""
    phone: Optional[str] = ""


# ---------------------------- Customers ----------------------------
class CustomerIn(BaseModel):
    name: str
    first_name: Optional[str] = ""
    last_name: Optional[str] = ""
    business_name: Optional[str] = ""
    email: Optional[str] = ""
    phone: Optional[str] = ""
    phone_alt: Optional[str] = ""
    address: Optional[str] = ""
    notes: Optional[str] = ""
    kind: Optional[str] = "residential"
    notify_email: bool = True
    notify_sms: bool = True
    form_recipient_email: Optional[str] = ""
    additional_contacts: List[ContactPerson] = []
    billing_address: Optional[Address] = None
    service_addresses: List[Address] = []


class ExternalApprovedQuoteIn(BaseModel):
    """Nexel → app webhook: a client whose quote was approved in Nexel.
    Creates Customer + Lead + an unscheduled Work Order."""
    name: Optional[str] = ""
    first_name: Optional[str] = ""
    last_name: Optional[str] = ""
    email: Optional[str] = ""
    phone: Optional[str] = ""
    address: Optional[str] = ""
    city: Optional[str] = ""
    postal_code: Optional[str] = ""
    dogs: Optional[int] = None
    frequency: Optional[str] = ""
    notes: Optional[str] = ""
    note: Optional[str] = ""
    message: Optional[str] = ""
    pricing: Optional[float] = None
    price: Optional[float] = None
    total: Optional[float] = None
    monthly_total: Optional[float] = None
    source: Optional[str] = "nexel"


class ExternalCustomerIn(BaseModel):
    """Payload for the API-key-secured external customer creation endpoint.
    Same shape as CustomerIn but `name` is optional — callers may send
    first/last or business_name instead."""
    name: Optional[str] = ""
    first_name: Optional[str] = ""
    last_name: Optional[str] = ""
    business_name: Optional[str] = ""
    email: Optional[str] = ""
    phone: Optional[str] = ""
    phone_alt: Optional[str] = ""
    kind: Optional[str] = "residential"
    notes: Optional[str] = ""
    notify_email: bool = True
    notify_sms: bool = True
    additional_contacts: List[ContactPerson] = []
    billing_address: Optional[Address] = None
    service_addresses: List[Address] = []
    source: Optional[str] = ""


# ---------------------------- Forms ----------------------------
class FormField(BaseModel):
    id: str
    type: str  # "date" | "text" | "textarea" | "checkbox" | "toggle_grid"
    label: str
    required: bool = False
    options: List[str] = []
    placeholder: Optional[str] = ""


class FormSection(BaseModel):
    id: str
    title: str = ""
    fields: List[FormField] = []


class FormTemplateIn(BaseModel):
    title: str = ""
    description: Optional[str] = ""
    sections: List[FormSection] = []
    active: bool = True


class FormSubmissionIn(BaseModel):
    tech_name: str = ""
    tech_email: Optional[str] = ""
    data: Dict[str, Any] = {}


# ---------------------------- Items ----------------------------
class ItemIn(BaseModel):
    name: str
    description: Optional[str] = ""
    type: str = "service"
    price: float = 0.0
    tax_percent: float = 13.0
    discount_percent: float = 0.0
    cost: float = 0.0
    vendor: Optional[str] = ""
    customer_group: Optional[str] = ""
    active: bool = True


# ---------------------------- Estimates ----------------------------
class EstimateLineItem(BaseModel):
    item_id: Optional[str] = ""
    name: str = ""
    description: Optional[str] = ""
    type: str = "service"
    qty: float = 1.0
    price: float = 0.0
    discount_amount: float = 0.0
    tax_percent: float = 13.0


class EstimateTier(BaseModel):
    """Optional Good / Better / Best alternative. When tiers are present on an
    estimate, the customer picks one on the public approval page and only that
    tier's line items flow into the resulting work order + invoice."""
    label: str  # e.g. "Good", "Better", "Best"
    badge: Optional[str] = ""  # short freeform like "Most popular"
    description: Optional[str] = ""
    line_items: List[EstimateLineItem] = []


class EstimateIn(BaseModel):
    customer_id: Optional[str] = ""
    customer_name: Optional[str] = ""
    customer_snapshot: Optional[Dict[str, Any]] = None
    job_name: Optional[str] = ""
    service_address: Optional[Address] = None
    service_address_key: Optional[str] = ""
    estimate_date: Optional[str] = ""
    expiry_date: Optional[str] = ""
    purchase_order: Optional[str] = ""
    status: str = "draft"
    line_items: List[EstimateLineItem] = []
    adjustment: float = 0.0
    markup_percent: float = 0.0
    notes: Optional[str] = ""
    tiers: Optional[List[EstimateTier]] = None  # if set, public page renders picker
    # Promo code snapshot (populated when admin applies a code in the editor).
    # `discount_code_amount` is frozen at time of application so later edits
    # to the code definition don't retroactively change the estimate/invoice.
    discount_code: Optional[str] = ""
    discount_code_type: Optional[str] = ""     # "percent" | "amount"
    discount_code_value: Optional[float] = 0.0


class EstimateApproveIn(BaseModel):
    token: str
    signature_name: Optional[str] = ""
    selected_tier_index: Optional[int] = None  # picks which tier the customer chose


# ---------------------------- Jobs / Staff ----------------------------
class JobIn(BaseModel):
    title: str
    customer_id: Optional[str] = ""
    customer_name: Optional[str] = ""
    description: Optional[str] = ""
    scheduled_at: Optional[str] = None
    status: str = "scheduled"
    price: float = 0.0
    address: Optional[str] = ""
    service_address: Optional[Address] = None
    service_address_key: Optional[str] = ""
    staff_ids: List[str] = []
    recurrence: str = "none"
    recurrence_until: Optional[str] = None
    lead_id: Optional[str] = ""
    line_items: List[Dict[str, Any]] = []


class StaffIn(BaseModel):
    name: str
    role: Optional[str] = "Tech"
    email: Optional[str] = ""
    phone: Optional[str] = ""
    color: Optional[str] = "#FF7139"
    active: bool = True
    password: Optional[str] = None  # Set during create/reset to mint the tech-app login


# ---------------------------- Quotes / Invoices ----------------------------
class QuoteIn(BaseModel):
    customer_id: str
    customer_name: Optional[str] = ""
    title: str
    line_items: List[Dict[str, Any]] = []
    total: float = 0.0
    status: str = "draft"
    notes: Optional[str] = ""


class InvoiceIn(BaseModel):
    customer_id: Optional[str] = ""
    customer_name: Optional[str] = ""
    customer_email: Optional[str] = ""
    customer_phone: Optional[str] = ""
    job_id: Optional[str] = ""
    lead_id: Optional[str] = ""
    amount: float
    currency: Optional[str] = "CAD"
    status: str = "unpaid"
    kind: str = "standard"
    line_items: List[Dict[str, Any]] = []
    due_date: Optional[str] = None
    notes: Optional[str] = ""
    po_number: Optional[str] = ""
    discount_code: Optional[str] = ""
    discount_code_type: Optional[str] = ""
    discount_code_value: Optional[float] = 0
    discount_code_amount: Optional[float] = 0


class InvoiceSendOut(BaseModel):
    pass


class InvoicePayIn(BaseModel):
    token: str
    origin_url: str


class PaymentRequestIn(BaseModel):
    kind: str = "deposit"
    percent: Optional[float] = None
    notes: Optional[str] = ""


# ---------------------------- Public quote wizard ----------------------------
class DemoRequestIn(BaseModel):
    name: str
    email: EmailStr
    phone: Optional[str] = ""
    business_name: Optional[str] = ""
    message: Optional[str] = ""
    referral_slug: Optional[str] = ""
    tenant_slug: Optional[str] = ""
    # Scoop It quote fields (optional; only used by /scoopit-style submissions)
    dogs: Optional[int] = None
    frequency: Optional[str] = ""
    deodorize: Optional[bool] = False
    address: Optional[str] = ""
    billing_preference: Optional[str] = ""  # "per_visit" | "monthly"
    analytics_session_id: Optional[str] = ""
    # Photo attachments — up to 3 image ids returned by /public/quote-photo
    photo_ids: Optional[List[str]] = None


class LeadStartIn(BaseModel):
    first_name: str
    last_name: str
    email: EmailStr
    phone: str
    street_address: str
    city: str
    postal_code: str
    email_ok: bool = True
    notes: Optional[str] = ""
    referral_slug: Optional[str] = ""
    analytics_session_id: Optional[str] = ""
    promo_code: Optional[str] = ""



class ResidentialQuoteIn(BaseModel):
    services: List[str]
    sqft: Optional[int] = Field(default=None, ge=0, le=20000)
    measurements: Optional[Dict[str, int]] = None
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
    referral_slug: Optional[str] = ""
    analytics_session_id: Optional[str] = ""
    promo_code: Optional[str] = ""
    lead_id: Optional[str] = ""   # if set, upgrade an existing contact-only lead


class CommercialQuoteIn(BaseModel):
    services: List[str]
    company_name: str
    building_sqft: Optional[int] = 0
    measurements: Optional[Dict[str, int]] = {}
    fleet_types: Optional[List[str]] = []
    frequency: Optional[str] = "one-time"
    first_name: str
    last_name: str
    email: EmailStr
    phone: str
    street_address: str
    city: str
    postal_code: str
    notes: Optional[str] = ""
    referral_slug: Optional[str] = ""
    email_ok: bool = True
    analytics_session_id: Optional[str] = ""
    promo_code: Optional[str] = ""


class ApproveQuoteIn(BaseModel):
    token: str


# ---------------------------- Stripe / Notifications ----------------------------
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


# ---------------------------- Partners ----------------------------
class PartnerIn(BaseModel):
    slug: str
    name: str
    role: Optional[str] = "Real Estate Agent"
    active: bool = True
    notes: Optional[str] = ""
