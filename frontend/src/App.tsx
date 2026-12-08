import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { getAuthStatus, setUnauthorizedHandler } from "./api/client";
import { LoginPage } from "./pages/LoginPage";
import { WorkspacePage } from "./pages/WorkspacePage";

type AuthState = "checking" | "locked" | "unlocked";

export default function App() {
  const [authState, setAuthState] = useState<AuthState>("checking");

  const lockVault = useCallback(() => {
    setAuthState("locked");
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(lockVault);
    return () => setUnauthorizedHandler(null);
  }, [lockVault]);

  useEffect(() => {
    let cancelled = false;
    getAuthStatus()
      .then((res) => {
        if (!cancelled) {
          setAuthState(res.authenticated ? "unlocked" : "locked");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthState("locked");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (authState === "checking") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          <span>正在连接站卡密盒...</span>
        </div>
      </main>
    );
  }

  if (authState === "locked") {
    return <LoginPage onSuccess={() => setAuthState("unlocked")} />;
  }

  return <WorkspacePage onLoggedOut={lockVault} />;
}
