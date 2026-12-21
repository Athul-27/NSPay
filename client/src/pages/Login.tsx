import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Card, ErrorBanner, Field, Input } from "../components/ui";
import { CurrencyScatter } from "../components/CurrencyScatter";
import { useAuth } from "../context/AuthContext";
import { errorMessage } from "../lib/api";

const DEMO_PASSWORD = "password123";

const DEMO_ACCOUNTS = [
  { label: "Requester", email: "requester@demo.com" },
  { label: "Approver", email: "approver@demo.com" },
  { label: "Admin", email: "admin@demo.com" },
];

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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

        <form
          className="space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setPending(true);
            setError(null);
            try {
              await login(email, password);
              navigate("/");
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setPending(false);
            }
          }}
        >
          {error && <ErrorBanner message={error} />}
          <Field label="Email">
            <Input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Signing in..." : "Sign in"}
          </Button>
        </form>

        <div className="mt-6 border-t border-border pt-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-faint">
            Demo accounts (password: password123)
          </p>
          <div className="flex flex-wrap gap-2">
            {DEMO_ACCOUNTS.map((account) => (
              <Button
                key={account.email}
                type="button"
                variant="secondary"
                className="px-2.5! py-1.5! text-xs!"
                disabled={pending}
                onClick={() => {
                  setEmail(account.email);
                  setPassword(DEMO_PASSWORD);
                }}
              >
                {account.label}
              </Button>
            ))}
          </div>
        </div>

        <p className="mt-6 text-center text-sm text-ink-muted">
          New here?{" "}
          <Link to="/register" className="font-medium text-accent transition-colors hover:text-accent-strong">
            Create an account
          </Link>
        </p>
      </Card>
    </div>
  );
}