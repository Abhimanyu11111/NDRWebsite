import { useEffect, useMemo, useState } from "react";
import { Download, UserCheck, Users, UserX, X } from "lucide-react";
import api from "../../api/axiosClient";
import { AdminLayout, Field, PageHeader, Pagination, SearchBox, Stat, StatusBadge } from "../../Component/admin/AdminUI";
import s from "../../Component/Styles/AdminUI.module.css";
import { downloadCSV, formatDate, formatNum, toLabel } from "../../Component/admin/adminFormat";

const PER_PAGE = 15;

// Users registered before the country field existed are Indian
const countryOf = (u) => u.country || "India";
const isActive = (u) => Boolean(u.is_active || u.status === "Active");
const initials = (name = "") => name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "?";

export default function ManageUsers() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(1);
  const [selectedUser, setSelectedUser] = useState(null);
  const [error, setError] = useState(null);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get("/admin/users");
      const data = res.data;
      if (Array.isArray(data)) setUsers(data);
      else if (Array.isArray(data?.users)) setUsers(data.users);
      else if (Array.isArray(data?.data)) setUsers(data.data);
      else setUsers([]);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load users.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchUsers(); }, []);

  useEffect(() => {
    if (!selectedUser) return undefined;
    const onKey = (e) => e.key === "Escape" && setSelectedUser(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedUser]);

  const countries = useMemo(() => [...new Set(users.map(countryOf))].sort(), [users]);
  const activeCount = users.filter(isActive).length;
  const adminCount = users.filter((u) => u.role === "ADMIN").length;

  const q = search.toLowerCase();
  const filteredUsers = users.filter(
    (u) =>
      (tab === "all" || (tab === "active" ? isActive(u) : !isActive(u))) &&
      (!countryFilter || countryOf(u) === countryFilter) &&
      (!q ||
        u.name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.phone?.includes(search) ||
        u.company?.toLowerCase().includes(q) ||
        countryOf(u).toLowerCase().includes(q))
  );

  useEffect(() => { setPage(1); }, [search, countryFilter, tab]);

  const hasFilters = Boolean(search || countryFilter || tab !== "all");
  const pageRows = filteredUsers.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  const exportUsers = () =>
    downloadCSV(
      filteredUsers.map((u) => ({
        ID: u.id, Name: u.name || "", Email: u.email || "", Phone: u.phone || "", Company: u.company || "",
        Country: countryOf(u), Role: u.role || "", Status: isActive(u) ? "Active" : "Inactive", Joined: formatDate(u.created_at),
      })),
      `users_${new Date().toISOString().slice(0, 10)}.csv`
    );

  const tabs = [
    { key: "all", label: "All", count: users.length },
    { key: "active", label: "Active", count: activeCount },
    { key: "inactive", label: "Inactive", count: users.length - activeCount },
  ];

  return (
    <AdminLayout title="Users" loading={loading} loadingText="Loading users…" error={error} onRetry={fetchUsers}>
      <PageHeader title="Users" subtitle="Everyone with an account on the portal.">
        <button className={s.btn} onClick={exportUsers} disabled={!filteredUsers.length}><Download size={16} /> Export CSV</button>
      </PageHeader>

      <div className={s.statGrid}>
        <Stat icon={Users} label="Total users" value={formatNum(users.length)} foot={`${adminCount} admin${adminCount === 1 ? "" : "s"}`} />
        <Stat icon={UserCheck} label="Active" value={formatNum(activeCount)} foot="Can sign in and book" />
        <Stat icon={UserX} label="Inactive" value={formatNum(users.length - activeCount)} foot="Blocked or not yet approved" />
      </div>

      <section className={s.section} aria-labelledby="users-title">
        <div className={s.panelHeader}>
          <h2 id="users-title" className={s.panelTitle}>All users <span className={s.countPill}>{filteredUsers.length}</span></h2>
        </div>
        <div className={s.toolbar}>
          <div className={s.tabs} role="tablist" aria-label="Filter by status">
            {tabs.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} className={`${s.tab} ${tab === t.key ? s.tabActive : ""}`} onClick={() => setTab(t.key)}>
                {t.label} ({t.count})
              </button>
            ))}
          </div>
          <span className={s.toolbarSpacer} />
          <SearchBox value={search} onChange={setSearch} placeholder="Search name, email, phone or company" width={280} />
          {countries.length > 1 && (
            <select className={s.field} style={{ width: 180 }} value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)} aria-label="Filter by country">
              <option value="">All countries</option>
              {countries.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
        </div>

        {filteredUsers.length === 0 ? (
          <div className={s.emptyState}>
            <p style={{ margin: "0 0 12px" }}>{hasFilters ? "No users match these filters." : "No users registered yet."}</p>
            {hasFilters && <button className={s.btn} onClick={() => { setSearch(""); setCountryFilter(""); setTab("all"); }}>Clear filters</button>}
          </div>
        ) : (
          <>
            <div className={s.tableScroll}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Phone</th>
                    <th>Company</th>
                    <th>Country</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Joined</th>
                    <th><span className={s.srOnly}>Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className={s.person}>
                          <span className={s.personAvatar} aria-hidden="true">{initials(u.name)}</span>
                          <span style={{ minWidth: 0 }}>
                            <span className={s.cellPrimary}>{u.name || "—"}</span>
                            <span className={s.cellSecondary}>{u.email || ""}</span>
                          </span>
                        </div>
                      </td>
                      <td className={`${s.nowrap} ${s.num}`}>{u.phone || "—"}</td>
                      <td>{u.company || "—"}</td>
                      <td className={s.nowrap}>{countryOf(u)}</td>
                      <td><span className={s.typeTag}>{toLabel(u.role || "USER")}</span></td>
                      <td><StatusBadge status={isActive(u) ? "ACTIVE" : "INACTIVE"} /></td>
                      <td className={s.nowrap}>{formatDate(u.created_at) || "—"}</td>
                      <td className={s.alignRight}><button className={s.btn} onClick={() => setSelectedUser(u)}>View</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} perPage={PER_PAGE} total={filteredUsers.length} onChange={setPage} />
          </>
        )}
      </section>

      {selectedUser && (
        <div className={s.overlay} onClick={() => setSelectedUser(null)}>
          <div className={s.dialogWide} role="dialog" aria-modal="true" aria-labelledby="user-title" onClick={(e) => e.stopPropagation()}>
            <div className={s.dialogHead}>
              <span className={s.personAvatar} aria-hidden="true">{initials(selectedUser.name)}</span>
              <h2 id="user-title" className={s.dialogTitle}>{selectedUser.name || "User"}</h2>
              <button className={s.iconBtn} onClick={() => setSelectedUser(null)} aria-label="Close"><X size={18} /></button>
            </div>
            <dl className={`${s.dl} ${s.dlSingle}`}>
              <Field row label="User ID">{`#${selectedUser.id}`}</Field>
              <Field row label="Email">{selectedUser.email}</Field>
              <Field row label="Phone">{selectedUser.phone}</Field>
              <Field row label="Company">{selectedUser.company}</Field>
              <Field row label="Country">{countryOf(selectedUser)}</Field>
              <Field row label="Role">{toLabel(selectedUser.role)}</Field>
              <Field row label="Status"><StatusBadge status={isActive(selectedUser) ? "ACTIVE" : "INACTIVE"} /></Field>
              <Field row label="Joined">{formatDate(selectedUser.created_at)}</Field>
            </dl>
            <div className={s.dialogFoot}>
              {selectedUser.email && <a className={s.btn} href={`mailto:${selectedUser.email}`}>Email user</a>}
              <button className={s.btnPrimary} onClick={() => setSelectedUser(null)} autoFocus>Close</button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
