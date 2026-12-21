import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Card, ErrorBanner, Field, Input } from "../components/ui";
import { CurrencyScatter } from "../components/CurrencyScatter";
import { useAuth } from "../context/AuthContext";
import { errorMessage } from "../lib/api";

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [department, setDepartment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-canvas p-4">
      <CurrencyScatter />
      <Card className="relative w-full max-w-md p-8 sm:p-10">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-gradient-to-br from-accent to-accent-strong text-lg font-bold text-white shadow-control">
            N
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">NSPay</h1>
            <p className="mt-1 text-sm text-ink-muted">Every dollar, accounted for.</p>
          </div>
        </div>

        <h2 className="mb-5 text-[15px] font-semibold tracking-[-0.01em] text-ink">Create account</h2>

        <form
          className="space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setPending(true);
            setError(null);
            try {
              await register(name, email, password, department || undefined);
              navigate("/");
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setPending(false);
            }
          }}
        >
          {error && <ErrorBanner message={error} />}
          <Field label="Full name">
            <Input
              type="text"
              required
              minLength={2}
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Email">
            <Input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password" hint="At least 8 characters">
            <Input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field label="Department">
            <Input
              type="text"
              autoComplete="organization-title"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            />
          </Field>
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Creating account..." : "Create account"}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-ink-muted">
          Already have an account?{" "}
          <Link to="/login" className="font-medium text-accent transition-colors hover:text-accent-strong">
            Log in
          </Link>
        </p>
      </Card>
    </div>
  );
}