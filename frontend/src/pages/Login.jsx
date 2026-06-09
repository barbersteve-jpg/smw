import { useState } from "react";
import { Link, useNavigate, Navigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { AUTH } from "@/constants/testIds";
import { Droplets } from "lucide-react";
import { toast } from "sonner";

export default function Login() {
  const { user, login, loading } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to="/dashboard" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const r = await login(email, password);
    setBusy(false);
    if (r.ok) {
      toast.success("Welcome back!");
      nav("/dashboard");
    } else {
      toast.error(r.error || "Login failed");
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="hidden lg:block relative bg-firefox-deep grain">
        <img src="https://images.unsplash.com/photo-1707897283727-31befe824066?crop=entropy&cs=srgb&fm=jpg&w=900&q=85" alt="" className="absolute inset-0 w-full h-full object-cover opacity-70" />
        <div className="absolute inset-0 bg-gradient-to-tr from-firefox-deep via-firefox-deep/60 to-transparent" />
        <div className="relative h-full flex flex-col justify-between p-12 text-white">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-firefox-orange"><Droplets size={18} /></span>
            <span className="font-display font-extrabold text-xl">BlueCollar IQ</span>
          </Link>
          <blockquote className="max-w-md">
            <p className="font-display font-bold text-2xl leading-snug">&ldquo;BlueCollar IQ added 42% more bookings in our first quarter. The crews actually use it.&rdquo;</p>
            <footer className="mt-4 text-white/70 text-sm">Marcus W. — Sparkle Wash Co.</footer>
          </blockquote>
        </div>
      </div>

      <div className="flex items-center justify-center p-8">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <h1 className="font-display font-black text-3xl text-firefox-deep">Welcome back</h1>
          <p className="text-firefox-deep/65 text-sm">Log in to manage your crew, jobs and invoices.</p>

          <div>
            <label className="text-xs font-semibold text-firefox-deep/70 uppercase tracking-widest">Email</label>
            <input data-testid={AUTH.emailInput} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5 w-full px-4 py-3 rounded-md border border-firefox-deep/15 focus:outline-none focus:ring-2 ring-firefox-blue" />
          </div>
          <div>
            <label className="text-xs font-semibold text-firefox-deep/70 uppercase tracking-widest">Password</label>
            <input data-testid={AUTH.passwordInput} type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1.5 w-full px-4 py-3 rounded-md border border-firefox-deep/15 focus:outline-none focus:ring-2 ring-firefox-blue" />
          </div>
          <button data-testid={AUTH.submitBtn} disabled={busy} className="btn-primary w-full py-3 rounded-md font-bold">
            {busy ? "Signing in..." : "Sign in"}
          </button>
          <p className="text-sm text-firefox-deep/65 text-center">
            New here? <Link data-testid={AUTH.toggleLink} to="/register" className="font-semibold text-firefox-orange hover:underline">Start free trial</Link>
          </p>
        </form>
      </div>
    </div>
  );
}
