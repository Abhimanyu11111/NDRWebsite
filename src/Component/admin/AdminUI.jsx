// Shared building blocks for every admin page, so they all share one layout and one look.
import { AlertCircle, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import AdminNavbar from "../AdminNavbar";
import s from "../Styles/AdminUI.module.css";
import { STATUS_TEXT, STATUS_TONE, toLabel } from "./adminFormat";

/**
 * Page frame: side navigation, a top bar with breadcrumbs and optional actions, and the content area.
 * `crumbs` is a list of { label, to } for the levels above the current page.
 */
export function AdminLayout({ title, crumbs = [], actions, loading, loadingText, error, onRetry, children }) {
  return (
    <div className={s.shell}>
      <AdminNavbar />
      <div className={s.main}>
        <header className={s.topBar}>
          <nav className={s.breadcrumb} aria-label="Breadcrumb">
            <Link to="/admin/dashboard" style={{ color: "inherit", textDecoration: "none" }}>Admin</Link>
            {crumbs.map((c) => (
              <span key={c.label} style={{ display: "contents" }}>
                <ChevronRight size={14} aria-hidden="true" />
                <Link to={c.to} style={{ color: "inherit", textDecoration: "none" }}>{c.label}</Link>
              </span>
            ))}
            <ChevronRight size={14} aria-hidden="true" />
            <strong aria-current="page">{title}</strong>
          </nav>
          {actions}
        </header>

        {loading ? (
          <div className={s.loading} role="status">
            <div className={s.loadingRing} />
            <p>{loadingText || "Loading…"}</p>
          </div>
        ) : error ? (
          <div className={s.content}>
            <div className={s.errorState} role="alert">
              <AlertCircle size={32} aria-hidden="true" />
              <h2>Something went wrong</h2>
              <p>{error}</p>
              {onRetry && <button className={s.btnPrimary} onClick={onRetry}>Try again</button>}
            </div>
          </div>
        ) : (
          <main className={s.content}>{children}</main>
        )}
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className={s.pageHeader}>
      <div>
        <h1 className={s.pageTitle}>{title}</h1>
        {subtitle && <p className={s.pageSub}>{subtitle}</p>}
      </div>
      {children && <div className={s.pageActions}>{children}</div>}
    </div>
  );
}

export function Stat({ label, value, foot, icon }) {
  const Icon = icon;
  return (
    <div className={s.stat}>
      <p className={s.statLabel}>{Icon && <Icon size={16} aria-hidden="true" />} {label}</p>
      <p className={s.statValue}>{value}</p>
      {foot && <p className={s.statFoot}>{foot}</p>}
    </div>
  );
}

export function StatusBadge({ status, label }) {
  const key = String(status || "").toUpperCase();
  return (
    <span className={`${s.status} ${s[STATUS_TONE[key] || "statusNeutral"]}`}>
      {label || STATUS_TEXT[key] || toLabel(status) || "Unknown"}
    </span>
  );
}

export function SearchBox({ value, onChange, placeholder, label, width }) {
  return (
    <div className={s.searchBox} style={width ? { width } : undefined}>
      <Search size={14} aria-hidden="true" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label || placeholder} />
      {value && (
        <button className={s.clearBtn} onClick={() => onChange("")} aria-label="Clear search"><X size={14} /></button>
      )}
    </div>
  );
}

export function Pagination({ page, perPage, total, onChange }) {
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  if (total <= perPage) return null;
  const pages = [];
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || Math.abs(i - page) <= 1) pages.push(i);
    else if (pages[pages.length - 1] !== "…") pages.push("…");
  }
  const from = (page - 1) * perPage + 1;
  const to = Math.min(page * perPage, total);
  return (
    <nav className={s.pagination} aria-label="Pagination">
      <span className={s.pageInfo}>{from}–{to} of {total}</span>
      <button className={s.pageBtn} onClick={() => onChange(page - 1)} disabled={page === 1} aria-label="Previous page"><ChevronLeft size={16} /></button>
      {pages.map((p, i) =>
        p === "…" ? (
          <span key={`e${i}`} className={s.pageBtn} aria-hidden="true">…</span>
        ) : (
          <button key={p} className={`${s.pageBtn} ${p === page ? s.pageBtnActive : ""}`} onClick={() => onChange(p)} aria-current={p === page ? "page" : undefined}>{p}</button>
        )
      )}
      <button className={s.pageBtn} onClick={() => onChange(page + 1)} disabled={page === totalPages} aria-label="Next page"><ChevronRight size={16} /></button>
    </nav>
  );
}

/** A label/value pair inside a <dl className={s.dl}>. */
export function Field({ label, children, row }) {
  const empty = children === null || children === undefined || children === "";
  return (
    <div className={`${s.dlItem} ${row ? s.dlRow : ""}`}>
      <dt>{label}</dt>
      <dd>{empty ? <span className={s.muted}>Not available</span> : children}</dd>
    </div>
  );
}

