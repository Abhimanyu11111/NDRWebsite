import { NavLink, useLocation } from "react-router-dom";
import { useState } from "react";
import {
  LayoutDashboard,
  Users,
  Database,
  Calendar,
  CreditCard,
  Lock,
  Bell,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import Emblem from "../assets/images/Emblem.png";
import api from "../api/axiosClient";
import s from "./Styles/AdminNavbar.module.css";

export default function AdminNavbar() {
  const [collapsed, setCollapsed] = useState(false);
  const { pathname } = useLocation();

  const navLinks = [
    { path: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { path: "/admin/managebookings", label: "Bookings", icon: Calendar, also: "/admin/bookingdetails" },
    { path: "/admin/payments", label: "Payments", icon: CreditCard },
    { path: "/admin/manageusers", label: "Users", icon: Users },
    { path: "/admin/managedata", label: "Rooms", icon: Database },
    { path: "/admin/datasets", label: "Dataset locks", icon: Lock },
    { path: "/admin/notifications", label: "Notifications", icon: Bell },
  ];

  const handleLogout = async () => {
    if (confirm("Are you sure you want to logout?")) {
      try {
        await api.post("/auth/logout");
      } catch {
        // Continue client-side logout even if the session is already expired.
      }
      localStorage.removeItem("token");
      localStorage.removeItem("refreshToken");
      localStorage.removeItem("admin");
      sessionStorage.clear();
      window.location.replace("/admin/login");
    }
  };

  return (
    <aside className={`${s.nav} ${collapsed ? s.collapsed : ""}`} aria-label="Admin navigation">
      <div className={s.brand}>
        <img src={Emblem} alt="" className={s.emblem} />
        {!collapsed && (
          <div className={s.brandText}>
            <span className={s.brandName}>National Data Repository</span>
            <span className={s.brandSub}>Admin portal</span>
          </div>
        )}
      </div>

      <button
        type="button"
        className={s.toggle}
        onClick={() => setCollapsed((c) => !c)}
        aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
        title={collapsed ? "Expand navigation" : "Collapse navigation"}
      >
        {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
      </button>

      <nav className={s.links}>
        {navLinks.map((link) => {
          const Icon = link.icon;
          return (
            <NavLink
              key={link.path}
              to={link.path}
              title={collapsed ? link.label : undefined}
              className={({ isActive }) => `${s.link} ${isActive || (link.also && pathname.startsWith(link.also)) ? s.active : ""}`}
            >
              <Icon size={20} strokeWidth={1.75} />
              {!collapsed && <span className={s.label}>{link.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      <div className={s.footer}>
        <button type="button" className={s.logout} onClick={handleLogout} title={collapsed ? "Sign out" : undefined}>
          <LogOut size={20} strokeWidth={1.75} />
          {!collapsed && <span className={s.label}>Sign out</span>}
        </button>
      </div>
    </aside>
  );
}
