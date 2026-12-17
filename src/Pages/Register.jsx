import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Eye,
  EyeOff,
  FileText,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import styles from "../Component/Styles/Register.module.css";
import { encryptPassword } from "../utils/passwordCrypto.js";
import { COUNTRIES, DEFAULT_COUNTRY, findCountry } from "../utils/countries.js";

const initialFormData = {
  name: "",
  email: "",
  phone: "",
  password: "",
  company: "",
  address: "",
  city: "",
  state: "",
  pincode: "",
  country: DEFAULT_COUNTRY,
  id_proof_type: "",
  id_proof_number: "",
  identity_certificate: null,
};

const BLOCKED_DOMAINS = [
  "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com",
  "rediffmail.com", "ymail.com", "aol.com", "icloud.com", "protonmail.com",
  "proton.me", "msn.com", "yahoo.in", "yahoo.co.in", "hotmail.co.in",
  "zohomail.com", "mail.com", "gmx.com", "inbox.com", "yandex.com",
];

function Field({ label, required, hint, htmlFor, children, className = "" }) {
  return (
    <div className={`${styles.field} ${className}`}>
      <label className={styles.label} htmlFor={htmlFor}>
        {label}{required && <span className={styles.req} aria-hidden="true">*</span>}
      </label>
      {children}
      {hint && <p className={styles.hint}>{hint}</p>}
    </div>
  );
}

function Section({ id, step, title, description, children }) {
  return (
    <section className={styles.card} id={id} aria-labelledby={`${id}-title`}>
      <header className={styles.cardHead}>
        <p className={styles.eyebrow}>Step {step} of 4</p>
        <h2 id={`${id}-title`}>{title}</h2>
        {description && <p className={styles.cardDesc}>{description}</p>}
      </header>
      {children}
    </section>
  );
}

const PASSWORD_RULES = [
  { label: "At least 12 characters", test: (v) => v.length >= 12 },
  { label: "One uppercase letter", test: (v) => /[A-Z]/.test(v) },
  { label: "One lowercase letter", test: (v) => /[a-z]/.test(v) },
  { label: "One number", test: (v) => /\d/.test(v) },
  { label: "One special character", test: (v) => /[^A-Za-z\d]/.test(v) },
];

const formatFileSize = (bytes) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function Register() {
  const [formData, setFormData] = useState(initialFormData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [emailVerificationToken, setEmailVerificationToken] = useState("");
  const [notice, setNotice] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [activeStep, setActiveStep] = useState("step-email");
  const fileInputRef = useRef(null);
  const messageRef = useRef(null);
  const navigate = useNavigate();

  const normalizedEmail = formData.email.trim().toLowerCase();
  const selectedCountry = findCountry(formData.country) || findCountry(DEFAULT_COUNTRY);
  const isIndia = selectedCountry.name === DEFAULT_COUNTRY;
  const emailVerified = Boolean(
    emailVerificationToken && verifiedEmail === normalizedEmail
  );

  useEffect(() => {
    if (resendCountdown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setResendCountdown((seconds) => Math.max(0, seconds - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCountdown]);

  useEffect(() => {
    if (error) messageRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);

  useEffect(() => {
    const ids = ["step-email", "step-account", "step-org", "step-doc"];
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveStep(visible[0].target.id);
      },
      { rootMargin: "-80px 0px -55% 0px" },
    );
    ids.forEach((id) => {
      const node = document.getElementById(id);
      if (node) observer.observe(node);
    });
    return () => observer.disconnect();
  }, []);

  const setCertificate = (file) => {
    if (file && !/\.(pdf|jpe?g|png)$/i.test(file.name)) {
      setFormData((current) => ({ ...current, identity_certificate: null }));
      setError("Identity certificate must be a PDF, PNG or JPG file.");
      return false;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setFormData((current) => ({ ...current, identity_certificate: null }));
      setError("Identity certificate must be smaller than 5 MB.");
      return false;
    }
    setFormData((current) => ({ ...current, identity_certificate: file }));
    setError("");
    return true;
  };

  const removeCertificate = () => {
    if (fileInputRef.current) fileInputRef.current.value = "";
    setFormData((current) => ({ ...current, identity_certificate: null }));
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) setCertificate(file);
  };

  const handleChange = (event) => {
    const { name, value, files } = event.target;

    if (name === "identity_certificate") {
      if (!setCertificate(files?.[0] || null)) event.target.value = "";
      return;
    } else {
      setFormData((current) => ({ ...current, [name]: value }));
      if (name === "email") {
        setOtp("");
        setOtpSent(false);
        setResendCountdown(0);
        setVerifiedEmail("");
        setEmailVerificationToken("");
        setNotice("");
      }
    }
    setError("");
  };

  const isPersonalEmail = (email) => {
    const domain = email.split("@")[1]?.toLowerCase();
    return domain ? BLOCKED_DOMAINS.includes(domain) : false;
  };

  const isStrongPassword = (value) =>
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,}$/.test(value);

  const sendOtp = async () => {
    setError("");
    setNotice("");

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail) || isPersonalEmail(normalizedEmail)) {
      setError("Please enter a valid official organization email before requesting an OTP.");
      return;
    }

    setOtpLoading(true);
    try {
      const response = await axios.post(
        `${import.meta.env.VITE_API_URL}/auth/registration-otp/send`,
        { email: normalizedEmail },
      );
      setOtp("");
      setOtpSent(true);
      setVerifiedEmail("");
      setEmailVerificationToken("");
      setResendCountdown(response.data?.resendAfterSeconds || 60);
      setNotice(`OTP sent to ${normalizedEmail}. It is valid for 30 minutes.`);
    } catch (requestError) {
      const retryAfter = Number(requestError.response?.data?.retryAfterSeconds || 0);
      if (retryAfter > 0) setResendCountdown(retryAfter);
      setError(requestError.response?.data?.msg || "Unable to send OTP. Please try again.");
    } finally {
      setOtpLoading(false);
    }
  };

  const verifyOtp = async () => {
    setError("");
    setNotice("");

    if (!/^\d{6}$/.test(otp)) {
      setError("Please enter the 6 digit OTP sent to your email.");
      return;
    }

    setOtpLoading(true);
    try {
      const response = await axios.post(
        `${import.meta.env.VITE_API_URL}/auth/registration-otp/verify`,
        { email: normalizedEmail, otp },
      );
      setVerifiedEmail(normalizedEmail);
      setEmailVerificationToken(response.data.verificationToken);
      setNotice("Email verified successfully. You can now submit your registration.");
    } catch (requestError) {
      setEmailVerificationToken("");
      setVerifiedEmail("");
      setError(requestError.response?.data?.msg || "OTP verification failed. Please try again.");
    } finally {
      setOtpLoading(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    if (!emailVerified) {
      setError("Please verify your official email address before registering.");
      return;
    }

    if (isPersonalEmail(formData.email)) {
      setError("Please use your official organization email. Personal email addresses are not allowed.");
      return;
    }

    const phoneDigits = formData.phone.replace(/\D/g, "");
    if (isIndia && !/^[6-9]\d{9}$/.test(phoneDigits)) {
      setError("Please enter a valid 10 digit Indian mobile number.");
      return;
    }
    // Full per-country check happens on the server
    if (!isIndia && (phoneDigits.length < 4 || phoneDigits.length > 15)) {
      setError(`Please enter a valid phone number for ${selectedCountry.name}.`);
      return;
    }

    if (!isStrongPassword(formData.password)) {
      setError("Password must be at least 12 characters and include uppercase, lowercase, a number and a special character.");
      return;
    }

    if (!formData.identity_certificate) {
      setError("Please upload your identity certificate (PDF, PNG or JPG, max 5 MB).");
      return;
    }

    setLoading(true);
    try {
      const { ciphertext, nonceToken } = await encryptPassword(formData.password);

      const data = new FormData();
      Object.entries(formData).forEach(([key, value]) => {
        if (value === null) return;
        data.append(key, key === "password" ? ciphertext : value);
      });
      data.append("passwordNonceToken", nonceToken);
      data.append("email_verification_token", emailVerificationToken);

      await axios.post(`${import.meta.env.VITE_API_URL}/auth/register`, data, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      setSuccess(true);
      setTimeout(() => navigate("/login"), 4000);
    } catch (requestError) {
      const { response } = requestError;
      if (response?.data?.code === "EMAIL_VERIFICATION_REQUIRED") {
        // Let the user request a fresh OTP right away instead of being stuck
        setEmailVerificationToken("");
        setVerifiedEmail("");
        setOtp("");
        setOtpSent(false);
        setResendCountdown(0);
        setNotice("");
      }
      setError(
        response?.data?.msg ||
        response?.data?.message ||
        (response
          ? `Registration failed (error ${response.status}). Please try again or contact support.`
          : "Could not reach the server. Please check your internet connection and try again.")
      );
    } finally {
      setLoading(false);
    }
  };

  const phoneDigits = formData.phone.replace(/\D/g, "");
  const phoneValid = isIndia
    ? /^[6-9]\d{9}$/.test(phoneDigits)
    : phoneDigits.length >= 4 && phoneDigits.length <= 15;
  const passwordChecks = PASSWORD_RULES.map((rule) => ({ ...rule, ok: rule.test(formData.password) }));
  const accountDone = Boolean(formData.name.trim()) && phoneValid && isStrongPassword(formData.password);
  const orgDone = Boolean(formData.company.trim() && formData.id_proof_type && formData.id_proof_number.trim());
  const docDone = Boolean(formData.identity_certificate);
  const steps = [
    { id: "step-email", label: "Verify email", done: emailVerified },
    { id: "step-account", label: "Account details", done: accountDone },
    { id: "step-org", label: "Organisation", done: orgDone },
    { id: "step-doc", label: "Identity document", done: docDone },
  ];
  const completedSteps = steps.filter((step) => step.done).length;
  const certificate = formData.identity_certificate;

  const goToStep = (id) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <Link to="/login" className={styles.brand}>
          <img src="/apple-touch-icon.png" alt="Emblem of India" className={styles.emblem} />
          <span className={styles.brandText}>
            <strong>National Data Repository</strong>
            <span>Directorate General of Hydrocarbons</span>
          </span>
        </Link>
        <div className={styles.topbarRight}>
          <span className={styles.topbarHint}>Already have an account?</span>
          <Link to="/login" className={styles.outlineButton}>Sign in</Link>
        </div>
      </header>

      <div className={styles.layout}>
        <nav className={styles.stepNav} aria-label="Registration steps">
          <p className={styles.navTitle}>Registration</p>
          <p className={styles.navMeta}>{completedSteps} of {steps.length} completed</p>
          <ol>
            {steps.map((step, index) => (
              <li key={step.id}>
                <button
                  type="button"
                  className={`${styles.navItem} ${activeStep === step.id ? styles.navActive : ""}`}
                  onClick={() => goToStep(step.id)}
                  aria-current={activeStep === step.id ? "step" : undefined}
                >
                  <span className={`${styles.navIcon} ${step.done ? styles.navIconDone : ""}`}>
                    {step.done ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : index + 1}
                  </span>
                  <span className={styles.navLabel}>
                    {step.label}
                    <small>{step.done ? "Completed" : "Required"}</small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <main className={styles.main}>
          <div className={styles.pageTitle}>
            <h1>Create an organisation account</h1>
            <p>Register your organisation to book Virtual Data Room sessions. An NDR administrator reviews every application before access is granted.</p>
          </div>

          <div ref={messageRef}>
            {success && (
              <div className={`${styles.messageBar} ${styles.success}`} role="status">
                <CheckCircle2 size={18} aria-hidden="true" />
                <span><strong>Registration submitted.</strong> Your account is pending admin approval. Redirecting to sign in...</span>
              </div>
            )}
            {error && (
              <div className={`${styles.messageBar} ${styles.error}`} role="alert">
                <AlertCircle size={18} aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className={styles.form}>
            <Section
              id="step-email"
              step={1}
              title="Verify your official email"
              description="Use your organisation's email address. Personal addresses such as Gmail, Yahoo or Outlook are not accepted."
            >
              <Field label="Official email address" required htmlFor="reg-email">
                <div className={styles.inlineRow}>
                  <div className={styles.inputWrap}>
                    <input
                      id="reg-email"
                      className={`${styles.input} ${emailVerified ? styles.inputVerified : ""}`}
                      type="email"
                      name="email"
                      value={formData.email}
                      placeholder="name@organisation.com"
                      onChange={handleChange}
                      autoComplete="email"
                      readOnly={emailVerified}
                      required
                    />
                    {emailVerified && (
                      <span className={styles.verifiedTag}><CheckCircle2 size={14} aria-hidden="true" />Verified</span>
                    )}
                  </div>
                  {!otpSent && !emailVerified && (
                    <button className={styles.primaryButton} type="button" onClick={sendOtp} disabled={otpLoading || !normalizedEmail}>
                      {otpLoading && <span className={styles.spinner} />}
                      {otpLoading ? "Sending..." : "Send code"}
                    </button>
                  )}
                </div>
              </Field>

              {emailVerified && (
                <button type="button" className={styles.linkButton} onClick={() => handleChange({ target: { name: "email", value: "" } })}>
                  Use a different email
                </button>
              )}

              {otpSent && !emailVerified && (
                <div className={styles.otpPanel}>
                  <p className={styles.otpLead}>
                    {notice || `We sent a 6 digit code to ${normalizedEmail}. It is valid for 30 minutes.`}
                  </p>
                  <label className={styles.label} htmlFor="reg-otp">Verification code</label>
                  <div className={styles.inlineRow}>
                    <input
                      id="reg-otp"
                      className={`${styles.input} ${styles.otpInput}`}
                      type="text"
                      value={otp}
                      onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          if (otp.length === 6) verifyOtp();
                        }
                      }}
                      placeholder="000000"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                    />
                    <button className={styles.primaryButton} type="button" onClick={verifyOtp} disabled={otpLoading || otp.length !== 6}>
                      {otpLoading && <span className={styles.spinner} />}
                      Verify
                    </button>
                    <button className={styles.subtleButton} type="button" onClick={sendOtp} disabled={otpLoading || resendCountdown > 0}>
                      <RefreshCw size={14} aria-hidden="true" />
                      {resendCountdown > 0 ? `Resend code in ${resendCountdown}s` : "Resend code"}
                    </button>
                  </div>
                </div>
              )}
            </Section>

            <Section id="step-account" step={2} title="Account details" description="The person who will manage bookings for this organisation.">
              <div className={styles.grid2}>
                <Field label="Full name" required htmlFor="reg-name">
                  <input id="reg-name" className={styles.input} name="name" value={formData.name} onChange={handleChange} autoComplete="name" required />
                </Field>
                <Field label="Country or region" required htmlFor="reg-country">
                  <div className={styles.selectWrap}>
                    <select id="reg-country" data-custom-arrow className={styles.input} name="country" value={formData.country} onChange={handleChange} required autoComplete="country-name">
                      {COUNTRIES.map((c) => (
                        <option key={c.name} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                    <ChevronDown className={styles.selectArrow} size={16} aria-hidden="true" />
                  </div>
                </Field>
                <Field label="Mobile number" required htmlFor="reg-phone" hint={isIndia ? "10 digit mobile number" : undefined}>
                  <div className={styles.phoneGroup}>
                    <span className={styles.dialCode}>+{selectedCountry.dial}</span>
                    {isIndia ? (
                      <input id="reg-phone" className={styles.input} type="tel" name="phone" value={formData.phone} onChange={handleChange} inputMode="numeric" autoComplete="tel-national" pattern="[6-9][0-9]{9}" maxLength={10} required />
                    ) : (
                      <input id="reg-phone" className={styles.input} type="tel" name="phone" value={formData.phone} onChange={handleChange} inputMode="tel" autoComplete="tel-national" maxLength={20} required />
                    )}
                  </div>
                </Field>
                <Field label="Password" required htmlFor="reg-password">
                  <div className={styles.inputWrap}>
                    <input id="reg-password" className={`${styles.input} ${styles.passwordInput}`} type={showPassword ? "text" : "password"} name="password" value={formData.password} onChange={handleChange} autoComplete="new-password" minLength={12} required aria-describedby="password-rules" />
                    <button className={styles.passwordToggle} type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"}>
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <ul className={styles.ruleList} id="password-rules" aria-label="Password requirements">
                    {passwordChecks.map((rule) => (
                      <li key={rule.label} className={rule.ok ? styles.ruleOk : ""}>
                        {rule.ok ? <CheckCircle2 size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                        {rule.label}
                      </li>
                    ))}
                  </ul>
                </Field>
              </div>
            </Section>

            <Section id="step-org" step={3} title="Organisation details" description="These details must match your registration or GST documents.">
              <div className={styles.grid2}>
                <Field label="Company or organisation name" required htmlFor="reg-company" className={styles.full}>
                  <input id="reg-company" className={styles.input} name="company" value={formData.company} onChange={handleChange} autoComplete="organization" required />
                </Field>
                <Field label="Organisation type" required htmlFor="reg-type">
                  <div className={styles.selectWrap}>
                    <select id="reg-type" data-custom-arrow className={styles.input} name="id_proof_type" value={formData.id_proof_type} onChange={handleChange} required>
                      <option value="">Select</option>
                      <option>Educational Institute</option>
                      <option>MSME</option>
                      <option>E&amp;P Organization</option>
                      <option>Service Provider</option>
                      <option>Investor</option>
                      <option>Others</option>
                    </select>
                    <ChevronDown className={styles.selectArrow} size={16} aria-hidden="true" />
                  </div>
                </Field>
                <Field label="ID proof number" required htmlFor="reg-idno" hint="Registration number, GST number or similar">
                  <input id="reg-idno" className={styles.input} name="id_proof_number" value={formData.id_proof_number} onChange={handleChange} autoComplete="off" required />
                </Field>
              </div>

              <div className={styles.divider} />
              <h3 className={styles.subTitle}>Address <span>Optional</span></h3>
              <div className={styles.grid3}>
                <Field label="Street address" htmlFor="reg-address" className={styles.full}>
                  <input id="reg-address" className={styles.input} name="address" value={formData.address} onChange={handleChange} autoComplete="street-address" />
                </Field>
                <Field label="City" htmlFor="reg-city">
                  <input id="reg-city" className={styles.input} name="city" value={formData.city} onChange={handleChange} autoComplete="address-level2" />
                </Field>
                <Field label={isIndia ? "State" : "State / province"} htmlFor="reg-state">
                  <input id="reg-state" className={styles.input} name="state" value={formData.state} onChange={handleChange} autoComplete="address-level1" />
                </Field>
                {isIndia ? (
                  <Field label="PIN code" htmlFor="reg-pin">
                    <input id="reg-pin" className={styles.input} name="pincode" value={formData.pincode} onChange={handleChange} inputMode="numeric" autoComplete="postal-code" pattern="[0-9]{6}" maxLength={6} />
                  </Field>
                ) : (
                  <Field label="Postal / ZIP code" htmlFor="reg-pin">
                    <input id="reg-pin" className={styles.input} name="pincode" value={formData.pincode} onChange={handleChange} autoComplete="postal-code" pattern="[A-Za-z0-9][A-Za-z0-9 \-]{1,9}" maxLength={10} title="Letters, numbers, spaces or hyphens (up to 10 characters)" />
                  </Field>
                )}
              </div>
            </Section>

            <Section id="step-doc" step={4} title="Identity document" description="Upload the certificate for the ID proof number you entered. PDF, PNG or JPG, up to 5 MB.">
              {certificate ? (
                <div className={styles.fileRow}>
                  <FileText className={styles.fileIcon} size={22} aria-hidden="true" />
                  <div className={styles.fileMeta}>
                    <strong title={certificate.name}>{certificate.name}</strong>
                    <span>{formatFileSize(certificate.size)}</span>
                  </div>
                  <button type="button" className={styles.subtleButton} onClick={() => fileInputRef.current?.click()}>Replace</button>
                  <button type="button" className={styles.iconButton} onClick={removeCertificate} aria-label="Remove file">
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <button
                  className={`${styles.dropzone} ${dragActive ? styles.dropzoneActive : ""}`}
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(event) => { event.preventDefault(); setDragActive(true); }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                >
                  <Upload size={20} aria-hidden="true" />
                  <span><strong>Browse files</strong> or drop a file here</span>
                </button>
              )}
              <input ref={fileInputRef} className={styles.hiddenFile} type="file" name="identity_certificate" accept=".pdf,.jpg,.jpeg,.png" onChange={handleChange} tabIndex={-1} aria-hidden="true" />
            </Section>

            <div className={styles.actionBar}>
              <p>
                By selecting Submit, you agree to the <Link to="/termsConditions">Terms &amp; Conditions</Link> and{" "}
                <Link to="/privacyPolicy">Privacy Policy</Link>.
              </p>
              <button className={`${styles.primaryButton} ${styles.submitButton}`} type="submit" disabled={loading || success || !emailVerified}>
                {loading && <span className={styles.spinner} />}
                {loading ? "Submitting..." : emailVerified ? "Submit" : "Verify email to continue"}
              </button>
            </div>
          </form>

          <footer className={styles.pageFooter}>
            © {new Date().getFullYear()} National Data Repository, Government of India
          </footer>
        </main>
      </div>
    </div>
  );
}

export default Register;
