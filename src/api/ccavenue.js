import axios from "./axiosClient";

const GATEWAY_BLOCKED_MESSAGE =
  "The payment page could not be opened. No amount has been charged. Please try again, or contact support if this continues.";

// How long to wait for the browser to report that it refused to open the gateway.
const BLOCK_CHECK_MS = 2000;

/**
 * Posts the encrypted request to CCAvenue (navigates away from the app).
 * Resolves once the browser has started leaving the page. Rejects if the
 * browser blocked the form, for example when the site's Content-Security-Policy
 * form-action does not allow the CCAvenue domain; without this check the page
 * would stay on "Processing..." with nothing happening.
 */
export const submitToCcavenue = ({ paymentUrl, encRequest, accessCode }) =>
  new Promise((resolve, reject) => {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = paymentUrl;

    const fields = { encRequest, access_code: accessCode };
    Object.entries(fields).forEach(([name, value]) => {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.appendChild(input);
    });

    let settled = false;
    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      document.removeEventListener("securitypolicyviolation", onViolation);
      window.removeEventListener("pagehide", onLeave);
      fn(arg);
    };
    const onViolation = (e) => {
      if (e.effectiveDirective === "form-action" || e.violatedDirective?.startsWith("form-action")) {
        form.remove();
        finish(reject, new Error(GATEWAY_BLOCKED_MESSAGE));
      }
    };
    const onLeave = () => finish(resolve);
    const timer = setTimeout(() => finish(resolve), BLOCK_CHECK_MS);

    document.addEventListener("securitypolicyviolation", onViolation);
    window.addEventListener("pagehide", onLeave);

    document.body.appendChild(form);
    form.submit();
  });

/** Starts (or retries) payment for an existing PENDING booking. Throws on failure. */
export const startPayment = async (bookingId) => {
  const res = await axios.post("/payment/initiate", { booking_id: bookingId });
  if (!res.data?.success) {
    throw new Error(res.data?.message || "Payment could not be started. Please try again.");
  }
  await submitToCcavenue(res.data);
};
