import { useState } from "react";
import { Link, useNavigate, Navigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { AUTH } from "@/constants/testIds";
import { Droplets } from "lucide-react";
import { toast } from "sonner";

export default function Register() {
  const { user, register, loading } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ name: "", business_name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to="/dashboard" replace />;

  const upd = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const r = await register(f);
    setBusy(false);
    if (r.ok) {
      toast.success("Account created. Welcome to BlueCollar IQ!");
      nav("/dashboard");
    } else {
      toast.error(r.error || "Registration failed");
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="flex items-center justify-center p-8 order-2 lg:order-1">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <h1 className="font-display font-black text-3xl text-firefox-deep">Start your 14-day trial</h1>
          <p className="text-firefox-deep/65 text-sm">No credit card required.</p>

          <div>
            <label className="text-xs font-semibold text-firefox-deep/70 uppercase tracking-widest">Your name</label>
            <input data-testid={AUTH.nameInput} required value={f.name} onChange={upd("name")} className="mt-1.5 w-full px-4 py-3 rounded-md border border-firefox-deep/15 focus:outline-none focus:ring-2 ring-firefox-blue" />
          </div>
          <div>
            <label className="text-xs font-semibold text-firefox-deep/70 uppercase tracking-widest">Business name</label>
            <input data-testid={AUTH.businessInput} value={f.business_name} onChange={upd("business_name")} className="mt-1.5 w-full px-4 py-3 rounded-md border border-firefox-deep/15 focus:outline-none focus:ring-2 ring-firefox-blue" />
          </div>
          <div>
            <label className="text-xs font-semibold text-firefox-deep/70 uppercase tracking-widest">Email</label>
            <input data-testid={AUTH.emailInput} type="email" required value={f.email} onChange={upd("email")} className="mt-1.5 w-full px-4 py-3 rounded-md border border-firefox-deep/15 focus:outline-none focus:ring-2 ring-firefox-blue" />
          </div>
          <div>
            <label className="text-xs font-semibold text-firefox-deep/70 uppercase tracking-widest">Password</label>
            <input data-testid={AUTH.passwordInput} type="password" required minLength={6} value={f.password} onChange={upd("password")} className="mt-1.5 w-full px-4 py-3 rounded-md border border-firefox-deep/15 focus:outline-none focus:ring-2 ring-firefox-blue" />
          </div>
          <button data-testid={AUTH.submitBtn} disabled={busy} className="btn-primary w-full py-3 rounded-md font-bold">
            {busy ? "Creating account..." : "Create account"}
          </button>
          <p className="text-sm text-firefox-deep/65 text-center">
            Already have one? <Link data-testid={AUTH.toggleLink} to="/login" className="font-semibold text-firefox-orange hover:underline">Sign in</Link>
          </p>
        </form>
      </div>

      <div className="hidden lg:block relative bg-firefox-deep grain order-1 lg:order-2">
        <img src="https://images.unsplash.com/photo-1779517226302-029fb0f68ba1?crop=entropy&cs=srgb&fm=jpg&w=900&q=85" alt="" className="absolute inset-0 w-full h-full object-cover opacity-70" />
        <div className="absolute inset-0 bg-gradient-to-tl from-firefox-deep via-firefox-deep/60 to-transparent" />
        <div className="relative h-full flex flex-col justify-between p-12 text-white">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-firefox-orange"><Droplets size={18} /></span>
            <span className="font-display font-extrabold text-xl">BlueCollar IQ</span>
          </Link>
          <div className="max-w-md">
            <h2 className="font-display font-black text-3xl leading-tight">Built for crews who get their hands wet.</h2>
            <p className="text-white/70 mt-3">Used by 12,000+ pressure washing operators across North America.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
