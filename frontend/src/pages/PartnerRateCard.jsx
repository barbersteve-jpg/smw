import React, { useEffect, useState } from "react";
import { useParams, Navigate, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { api } from "@/lib/api";
import { getPartnerBySlug } from "@/constants/partners";

const css = `
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap');

.mrc-page, .mrc-page *, .mrc-page *::before, .mrc-page *::after { box-sizing: border-box; margin: 0; padding: 0; }

.mrc-page {
  font-family: 'Inter', sans-serif;
  background: #f0f2f5;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 32px 16px;
}

.mrc-toolbar {
  width: 760px;
  max-width: 100%;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-bottom: 12px;
}

.mrc-print-btn, .mrc-quote-btn {
  background: #212837;
  color: #ffffff;
  border: none;
  font-family: 'Inter', sans-serif;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 1px;
  text-transform: uppercase;
  padding: 10px 18px;
  border-radius: 3px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  transition: background 0.15s ease;
  box-shadow: 0 2px 8px rgba(33,40,55,0.15);
  text-decoration: none;
}
.mrc-print-btn:hover { background: #f57217; }
.mrc-print-btn svg, .mrc-quote-btn svg { width: 14px; height: 14px; }

.mrc-quote-btn { background: #f57217; }
.mrc-quote-btn:hover { background: #d85e0a; color: #ffffff; }

.mrc-card {
  background: #ffffff;
  width: 760px;
  max-width: 100%;
  border-radius: 4px;
  overflow: hidden;
  box-shadow: 0 4px 32px rgba(33,40,55,0.13);
}

.mrc-header {
  background: #212837;
  padding: 36px 48px 32px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
}

.mrc-header-left img { height: 80px; display: block; }
.mrc-header-right { text-align: right; }
.mrc-header-right .mrc-label {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #f57217;
  margin-bottom: 4px;
}
.mrc-header-right h1 {
  font-size: 22px;
  font-weight: 700;
  color: #f8f7f7;
  line-height: 1.2;
}

.mrc-intro { background: #f57217; padding: 14px 48px; }
.mrc-intro p { font-size: 13px; font-weight: 500; color: #ffffff; line-height: 1.6; }

.mrc-body { padding: 40px 48px; }

.mrc-section-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #8c99a4;
  margin-bottom: 18px;
}

.mrc-packages { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 36px; }
.mrc-package { border: 2px solid #e8eaed; border-radius: 4px; position: relative; }
.mrc-package.mrc-featured { border-color: #f57217; }

.mrc-package-badge { display: none; }
.mrc-package.mrc-featured .mrc-package-badge {
  display: block;
  position: absolute;
  top: -11px;
  right: 14px;
  background: #f57217;
  color: #fff;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  padding: 4px 10px;
  border-radius: 2px;
  box-shadow: 0 2px 6px rgba(245,114,23,0.4);
}

.mrc-package-header { background: #212837; padding: 20px 24px 16px; border-radius: 2px 2px 0 0; }
.mrc-package-name { font-size: 16px; font-weight: 700; color: #f8f7f7; margin-bottom: 4px; }
.mrc-package-subtitle { font-size: 11px; color: #8c99a4; font-weight: 400; }
.mrc-package-body { padding: 20px 24px; }

.mrc-discount-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 16px;
  padding-bottom: 16px;
  border-bottom: 1px solid #e8eaed;
}
.mrc-discount-num { font-size: 42px; font-weight: 800; color: #f57217; line-height: 1; }
.mrc-discount-label { font-size: 13px; font-weight: 600; color: #212837; line-height: 1.3; }

.mrc-includes-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #8c99a4;
  margin-bottom: 10px;
}
.mrc-includes-list { list-style: none; }
.mrc-includes-list li {
  font-size: 13px;
  color: #3a4050;
  padding: 5px 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 400;
}
.mrc-includes-list li::before {
  content: '';
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #517ba7;
  flex-shrink: 0;
}
.mrc-package.mrc-featured .mrc-includes-list li::before { background: #f57217; }

.mrc-typical-price {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid #e8eaed;
  font-size: 11px;
  color: #8c99a4;
  font-weight: 500;
}
.mrc-typical-price span { color: #212837; font-weight: 600; }

.mrc-refer-section { margin-bottom: 32px; }
.mrc-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.mrc-step { background: #f8f7f7; border-radius: 4px; padding: 18px 20px; display: flex; flex-direction: column; gap: 8px; }
.mrc-step-num {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #212837;
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.mrc-step-text { font-size: 12.5px; color: #3a4050; line-height: 1.5; font-weight: 400; }

.mrc-guarantees { display: flex; gap: 12px; margin-bottom: 36px; flex-wrap: wrap; }
.mrc-guarantee-pill {
  background: #212837;
  color: #f8f7f7;
  font-size: 11px;
  font-weight: 500;
  padding: 7px 14px;
  border-radius: 2px;
}

.mrc-footer {
  background: #212837;
  padding: 24px 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
}
.mrc-footer-contact { display: flex; flex-direction: column; gap: 4px; }
.mrc-footer-contact .mrc-contact-item { font-size: 12px; color: #8c99a4; font-weight: 400; }
.mrc-footer-contact .mrc-contact-item strong { color: #f8f7f7; font-weight: 600; }
.mrc-footer-tagline {
  font-size: 11px;
  color: #8c99a4;
  text-align: right;
  font-style: italic;
  max-width: 220px;
  line-height: 1.5;
}

.mrc-divider { height: 1px; background: #e8eaed; margin-bottom: 32px; }

@media (max-width: 720px) {
  .mrc-header, .mrc-intro, .mrc-body, .mrc-footer { padding-left: 24px; padding-right: 24px; }
  .mrc-packages { grid-template-columns: 1fr; }
  .mrc-steps { grid-template-columns: 1fr; }
  .mrc-header { flex-direction: column; align-items: flex-start; }
  .mrc-header-right { text-align: left; }
  .mrc-footer { flex-direction: column; align-items: flex-start; }
  .mrc-footer-tagline { text-align: left; }
}

@media print {
  .mrc-page { background: white; padding: 0; }
  .mrc-card { box-shadow: none; width: 100%; }
  .mrc-toolbar { display: none !important; }
}
`;

export default function PartnerRateCard() {
  const { slug } = useParams();
  const fallback = getPartnerBySlug(slug);
  const [partner, setPartner] = useState(fallback);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const fetchPartner = async () => {
      setLoading(true);
      setNotFound(false);
      try {
        const { data } = await api.get(`/public/partners/${slug}`);
        if (!cancelled) setPartner(data);
      } catch {
        if (!cancelled && !fallback) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchPartner();
    return () => { cancelled = true; };
  }, [slug, fallback]);

  if (!loading && notFound && !partner) {
    return <Navigate to="/" replace />;
  }

  if (!partner) {
    return (
      <div className="mrc-page" data-testid="partner-rate-card-loading">
        <style>{css}</style>
      </div>
    );
  }

  const handlePrint = () => {
    if (typeof window !== "undefined") window.print();
  };

  const quoteHref = `/quote?ref=${encodeURIComponent(slug)}`;

  return (
    <div className="mrc-page" data-testid="partner-rate-card-page">
      <Helmet>
        <title>{`Real Estate Partner Rate Card — ${partner.name} · Simcoe Mobile Wash`}</title>
        <meta name="description" content={`Exclusive Simcoe Mobile Wash referral pricing for ${partner.name}'s seller clients — pre-listing exterior cleaning with 100% satisfaction guarantee.`} />
        <meta name="robots" content="noindex,nofollow" />
      </Helmet>
      <style>{css}</style>

      <div className="mrc-toolbar">
        <Link
          to={quoteHref}
          className="mrc-quote-btn"
          data-testid="partner-rate-card-quote-btn"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
            <line x1="9" y1="15" x2="15" y2="15"></line>
          </svg>
          Get a quote
        </Link>
        <button
          type="button"
          className="mrc-print-btn"
          onClick={handlePrint}
          data-testid="partner-rate-card-print-btn"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 6 2 18 2 18 9"></polyline>
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
            <rect x="6" y="14" width="12" height="8"></rect>
          </svg>
          Save as PDF
        </button>
      </div>

      <div className="mrc-card">
        <div className="mrc-header">
          <div className="mrc-header-left">
            <img src="https://customer-assets.emergentagent.com/job_service-dispatch-50/artifacts/f29y6cbs_ChatGPT%20Image%20Jun%209%2C%202026%2C%2008_26_21%20PM.png" alt="Simcoe Mobile Wash" />
          </div>
          <div className="mrc-header-right">
            <div className="mrc-label">Partner Program · {partner.name}</div>
            <h1>{partner.role || "Real Estate Agent"}<br />Rate Card</h1>
          </div>
        </div>

        <div className="mrc-intro">
          <p>Help your seller clients make a strong first impression — and earn their trust by connecting them with a service that&apos;s backed by a 100% satisfaction guarantee. Refer your clients to Simcoe Mobile Wash before listing and they receive an exclusive discount on professional exterior cleaning.</p>
        </div>

        <div className="mrc-body">
          <div className="mrc-section-label">Exclusive Referral Pricing</div>
          <div className="mrc-packages">
            <div className="mrc-package">
              <div className="mrc-package-header">
                <div className="mrc-package-name">Curb Appeal Package</div>
                <div className="mrc-package-subtitle">Best for most residential listings</div>
              </div>
              <div className="mrc-package-body">
                <div className="mrc-discount-row">
                  <div className="mrc-discount-num">10%</div>
                  <div className="mrc-discount-label">off for your<br />referred clients</div>
                </div>
                <div className="mrc-includes-label">Includes</div>
                <ul className="mrc-includes-list">
                  <li>Full house exterior wash</li>
                  <li>Driveway &amp; walkway cleaning</li>
                  <li>Same-day quote turnaround</li>
                  <li>Priority scheduling</li>
                </ul>
                <div className="mrc-typical-price">Typical price: <span>$400 – $600</span></div>
              </div>
            </div>

            <div className="mrc-package mrc-featured">
              <div className="mrc-package-badge">Most Popular</div>
              <div className="mrc-package-header">
                <div className="mrc-package-name">Full Pre-Listing Package</div>
                <div className="mrc-package-subtitle">Complete curb-to-back exterior detail</div>
              </div>
              <div className="mrc-package-body">
                <div className="mrc-discount-row">
                  <div className="mrc-discount-num">15%</div>
                  <div className="mrc-discount-label">off for your<br />referred clients</div>
                </div>
                <div className="mrc-includes-label">Includes</div>
                <ul className="mrc-includes-list">
                  <li>Full house exterior wash</li>
                  <li>Driveway &amp; walkway cleaning</li>
                  <li>Deck &amp; patio cleaning</li>
                  <li>Gutter cleaning</li>
                  <li>Same-day quote turnaround</li>
                  <li>Priority scheduling</li>
                </ul>
                <div className="mrc-typical-price">Typical price: <span>$650 – $950</span></div>
              </div>
            </div>
          </div>

          <div className="mrc-divider"></div>

          <div className="mrc-refer-section">
            <div className="mrc-section-label">How to Refer a Client</div>
            <div className="mrc-steps">
              <div className="mrc-step">
                <div className="mrc-step-num">1</div>
                <div className="mrc-step-text">Share this rate card with your seller client before their listing appointment.</div>
              </div>
              <div className="mrc-step">
                <div className="mrc-step-num">2</div>
                <div className="mrc-step-text">Client calls or emails Simcoe Mobile Wash and mentions your name.</div>
              </div>
              <div className="mrc-step">
                <div className="mrc-step-num">3</div>
                <div className="mrc-step-text">We schedule quickly — typically within 48 hours — so listing photos aren&apos;t delayed.</div>
              </div>
            </div>
          </div>

          <div className="mrc-divider"></div>

          <div className="mrc-section-label">Why Agents Recommend Us</div>
          <div className="mrc-guarantees">
            <div className="mrc-guarantee-pill">100% Satisfaction Guarantee</div>
            <div className="mrc-guarantee-pill">$5M Liability Insurance</div>
            <div className="mrc-guarantee-pill">Self-Contained Water Supply</div>
            <div className="mrc-guarantee-pill">10+ Years Experience</div>
            <div className="mrc-guarantee-pill">Same-Day Quotes</div>
            <div className="mrc-guarantee-pill">Year-Round Service</div>
          </div>
        </div>

        <div className="mrc-footer">
          <div className="mrc-footer-contact">
            <div className="mrc-contact-item"><strong>Steve Barber</strong> — Simcoe Mobile Wash</div>
            <div className="mrc-contact-item"><strong>705-431-6653</strong></div>
            <div className="mrc-contact-item"><strong>info@simcoemobilewash.com</strong></div>
            <div className="mrc-contact-item">simcoemobilewash.com</div>
          </div>
          <div className="mrc-footer-tagline">Serving Barrie, Collingwood, Orillia, Wasaga Beach &amp; surrounding areas since 2014.</div>
        </div>
      </div>
    </div>
  );
}
