import { useEffect, useRef } from "react";

// The backend captcha token is valid for 3 minutes (backend/utils/captcha.js).
// Refresh a little before that, so a correct answer is never rejected because
// the user took a while to fill in the form. Timed from when the captcha was
// received, not from the token's server timestamp, so client clock skew can't
// make it fire late.
const REFRESH_AFTER_MS = 150 * 1000;

export default function useCaptchaAutoRefresh(captcha, loadCaptcha) {
  const loadedAtRef = useRef(0);

  useEffect(() => {
    if (!captcha?.token) return undefined;
    loadedAtRef.current = Date.now();
    const timer = setTimeout(loadCaptcha, REFRESH_AFTER_MS);
    return () => clearTimeout(timer);
  }, [captcha, loadCaptcha]);

  // Background tabs may delay timers, so re-check when the tab is shown again.
  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        loadedAtRef.current &&
        Date.now() - loadedAtRef.current >= REFRESH_AFTER_MS
      ) {
        loadCaptcha();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [loadCaptcha]);
}
