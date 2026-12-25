import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { useAuth } from "@/features/auth/useAuth";
import { authFailure, privateDestination } from "@/features/auth/authNavigation";

type AuthMode = "login" | "signup";

type AuthPageProps = {
  mode: AuthMode;
};

type LocationState = {
  from?: string;
};

export default function AuthPage({ mode }: AuthPageProps) {
  const isSignUp = mode === "signup";
  const { signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState | null;

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const destination = privateDestination(state);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      if (isSignUp) {
        const result = await signUp(email, password, displayName);

        if (result.requiresEmailConfirmation) {
          setSuccessMessage(
            "Check your email for a confirmation link. If you already have an account, sign in or reset your password.",
          );
          return;
        }
      } else {
        await signIn(email, password);
      }

      navigate(destination, { replace: true });
    } catch (error) {
      setErrorMessage(authFailure(error, "Authentication failed. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-background px-4 py-10 sm:px-6">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-md items-center">
        <section className="w-full rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
          <header className="mb-7 space-y-2">
            <Link to="/" className="text-sm font-medium text-primary">Study Buddy Hub</Link>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {isSignUp ? "Create your account" : "Welcome back"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {isSignUp
                ? "Choose your subjects and start building your personal study dashboard."
                : "Sign in to continue to your study dashboard."}
            </p>
          </header>

          <form className="space-y-5" onSubmit={handleSubmit}>
            {isSignUp ? (
              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-foreground"
                  htmlFor="display-name"
                >
                  Display name
                </label>
                <Input
                  id="display-name"
                  name="displayName"
                  type="text"
                  autoComplete="name"
                  maxLength={80}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  className="h-11"
                  placeholder="Your name"
                />
              </div>
            ) : null}

            <div className="space-y-2">
              <label
                className="text-sm font-medium text-foreground"
                htmlFor="email"
              >
                Email
              </label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-11"
                placeholder="you@example.com"
              />
            </div>

            <div className="space-y-2">
              <label
                className="text-sm font-medium text-foreground"
                htmlFor="password"
              >
                Password
              </label>
              <PasswordInput
                id="password"
                name="password"
                autoComplete={isSignUp ? "new-password" : "current-password"}
                required
                minLength={isSignUp ? 8 : 1}
                maxLength={isSignUp ? 128 : undefined}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-describedby={isSignUp ? "password-hint" : undefined}
              />
              {isSignUp ? (
                <p id="password-hint" className="text-xs text-muted-foreground">
                  Use at least 8 characters.
                </p>
              ) : (
                <Link
                  className="inline-flex min-h-8 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
                  to="/reset-password"
                >
                  Forgot password?
                </Link>
              )}
            </div>

            {errorMessage ? (
              <p
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                role="alert"
              >
                {errorMessage}
              </p>
            ) : null}

            {successMessage ? (
              <p
                className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm text-foreground"
                role="status"
              >
                {successMessage}
              </p>
            ) : null}

            <Button type="submit" disabled={submitting} className="h-11 w-full">
              {submitting
                ? isSignUp
                  ? "Creating account…"
                  : "Signing in…"
                : isSignUp
                  ? "Create account"
                  : "Sign in"}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {isSignUp ? "Already have an account?" : "New to Study Buddy Hub?"}{" "}
            <Link
              className="font-medium text-primary underline-offset-4 hover:underline"
              to={isSignUp ? "/login" : "/signup"}
              state={state}
            >
              {isSignUp ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}
