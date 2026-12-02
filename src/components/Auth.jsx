import "./Auth.css";

import { useState } from "react";
import { supabase } from "../lib/supabaseClient";

function Auth({ isRecovery = false, onRecoveryComplete }) {
  const [mode, setMode] = useState("login"); // "login" | "register" | "forgot"
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  function switchMode(nextMode) {
    setMode(nextMode);
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setNeedsVerification(false);
    setMessage("");
    setErrorMsg("");
  }

  async function handleResendVerification() {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setErrorMsg("Enter your email address to resend the verification email.");
      return;
    }

    setResending(true);
    setMessage("");
    setErrorMsg("");

    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: normalizedEmail,
        options: {
          emailRedirectTo: window.location.origin,
        },
      });

      if (error) throw error;

      setMessage("Verification email sent! Please check your inbox and spam folder.");
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setResending(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setMessage("");
    setErrorMsg("");

    const normalizedEmail = email.trim().toLowerCase();

    try {
      if (isRecovery) {
        if (password !== confirmPassword) {
          throw new Error("Passwords do not match.");
        }

        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;

        setMessage("Password updated! Logging you in...");
        onRecoveryComplete?.();
        return;
      }

      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(
          normalizedEmail,
          {
            redirectTo: window.location.origin,
          }
        );

        if (error) throw error;

        setMessage("Password reset link sent! Check your email inbox.");
        return;
      }

      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (error) {
          if (
            error.code === "email_not_confirmed" ||
            /not confirmed/i.test(error.message)
          ) {
            setNeedsVerification(true);
            throw new Error(
              "Your email is not verified yet. Please check your inbox or resend the verification email below."
            );
          }

          if (
            error.code === "invalid_credentials" ||
            /invalid login credentials/i.test(error.message)
          ) {
            throw new Error(
              "Invalid email or password. Make sure your email is verified and your password is correct, or reset your password."
            );
          }

          throw error;
        }

        setMessage("Login successful!");
      } else {
        const trimmedName = name.trim();
        if (!trimmedName) {
          throw new Error("Please enter your full name.");
        }

        if (password !== confirmPassword) {
          throw new Error("Passwords do not match.");
        }

        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            data: { full_name: trimmedName },
            emailRedirectTo: window.location.origin,
          },
        });

        if (error) throw error;

        // When Confirm email is enabled, Supabase returns an obfuscated user
        // with an empty identities array instead of an error if the email exists.
        if (
          data?.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          throw new Error(
            "An account with this email already exists. Please log in with your existing password or reset your password."
          );
        }

        if (data?.session) {
          setMessage("Registration successful!");
        } else {
          setNeedsVerification(true);
          setMessage(
            "Registration successful! Please check your email and click the verification link before logging in."
          );
        }
      }
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setLoading(false);
    }
  }

  const title = isRecovery
    ? "Set New Password"
    : mode === "login"
    ? "Welcome Back"
    : mode === "register"
    ? "Create Account"
    : "Reset Password";

  const subtitle = isRecovery
    ? "Enter your new password below"
    : mode === "login"
    ? "Login to your team workspace"
    : mode === "register"
    ? "Register to join your team workspace"
    : "We'll send a password reset link to your email";

  const submitLabel = loading
    ? "Please wait..."
    : isRecovery
    ? "Update Password"
    : mode === "login"
    ? "Login"
    : mode === "register"
    ? "Register"
    : "Send Reset Link";

  return (
    <div className="auth-container">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h2>{title}</h2>
        <p>{subtitle}</p>

        {!isRecovery && mode === "register" && (
          <input
            type="text"
            name="fullName"
            autoComplete="name"
            placeholder="Full Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        )}

        {!isRecovery && (
          <input
            type="email"
            name="email"
            autoComplete="email"
            placeholder="Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        )}

        {(isRecovery || mode === "login" || mode === "register") && (
          <div className="auth-password-field">
            <input
              type={showPassword ? "text" : "password"}
              name="password"
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              placeholder={isRecovery ? "New Password" : "Password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
            />
            <button
              type="button"
              className="auth-password-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        )}

        {(isRecovery || mode === "register") && (
          <input
            type={showPassword ? "text" : "password"}
            name="confirmPassword"
            autoComplete="new-password"
            placeholder="Confirm Password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            minLength={6}
            required
          />
        )}

        {!isRecovery && mode === "login" && (
          <div className="auth-forgot-row">
            <button
              type="button"
              className="auth-toggle"
              onClick={() => switchMode("forgot")}
            >
              Forgot password?
            </button>
          </div>
        )}

        <button type="submit" disabled={loading}>
          {submitLabel}
        </button>

        {errorMsg && <p className="auth-feedback auth-error">{errorMsg}</p>}
        {message && <p className="auth-feedback auth-success">{message}</p>}

        {!isRecovery && needsVerification && (
          <button
            type="button"
            className="auth-secondary-btn"
            onClick={handleResendVerification}
            disabled={resending}
          >
            {resending ? "Sending..." : "Resend verification email"}
          </button>
        )}

        {!isRecovery && (
          <p className="auth-switch">
            {mode === "login"
              ? "Don't have an account?"
              : mode === "register"
              ? "Already have an account?"
              : "Remembered your password?"}
            <button
              type="button"
              className="auth-toggle"
              onClick={() =>
                switchMode(mode === "login" ? "register" : "login")
              }
            >
              {mode === "login" ? "Register" : "Login"}
            </button>
          </p>
        )}
      </form>
    </div>
  );
}

export default Auth;
