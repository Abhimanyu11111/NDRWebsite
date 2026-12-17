import { useEffect, useState } from "react";
import { Building2, DoorOpen, Plus, Trash2, Users, X } from "lucide-react";
import api from "../../api/axiosClient";
import { AdminLayout, Field, PageHeader, SearchBox, Stat } from "../../Component/admin/AdminUI";
import s from "../../Component/Styles/AdminUI.module.css";
import { formatINR, licenceLabel } from "../../Component/admin/adminFormat";

// Temporary UI switch. Set to true when room creation should be available again.
const SHOW_ADD_ROOM = false;

// Same rule as the backend (utils/bookingDuration.js): 8 hours = hourly rate x 8, or a third of the day rate.
const eightHourPrice = (room) => {
  const hourly = Number(room.hourly_rate || 0);
  const day = Number(room.full_day_rate || 0);
  return Math.round((hourly > 0 ? hourly * 8 : day / 3) * 100) / 100;
};

export default function ManageData() {
  const [rooms, setRooms] = useState([]);
  const [newRoom, setNewRoom] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [addingRoom, setAddingRoom] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchRooms = async () => {
    try {
      setError(null);
      const res = await api.get("/admin/rooms/all");
      const data = res.data;
      if (Array.isArray(data)) setRooms(data);
      else if (Array.isArray(data?.rooms)) setRooms(data.rooms);
      else if (Array.isArray(data?.data)) setRooms(data.data);
      else setRooms([]);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load rooms.");
      setRooms([]);
    } finally {
      setLoading(false);
    }
  };

  const addRoom = async () => {
    if (!newRoom.trim()) return;
    setActionError(null);
    setAddingRoom(true);
    try {
      await api.post("/admin/rooms/create", { title: newRoom });
      setNewRoom("");
      fetchRooms();
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to add room.");
    } finally {
      setAddingRoom(false);
    }
  };

  const deleteRoom = async () => {
    if (!confirmDelete) return;
    setActionError(null);
    setDeleting(true);
    try {
      await api.delete(`/admin/rooms/${confirmDelete.id}`);
      setConfirmDelete(null);
      fetchRooms();
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to delete room.");
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => { fetchRooms(); }, []);

  const q = searchQuery.toLowerCase();
  const filteredRooms = rooms.filter(
    (r) => !q || r.title?.toLowerCase().includes(q) || r.license_type?.toLowerCase().includes(q) || r.room_type?.toLowerCase().includes(q)
  );
  const totalSeats = rooms.reduce((n, r) => n + Number(r.capacity || 0), 0);

  return (
    <AdminLayout title="Rooms" loading={loading} loadingText="Loading rooms…" error={error} onRetry={() => { setLoading(true); fetchRooms(); }}>
      <PageHeader title="Rooms" subtitle="Data rooms open for booking, with their licence and rates." />

      {actionError && (
        <div className={s.messageBars}>
          <div className={`${s.messageBar} ${s.messageBarDanger}`} role="alert">
            <span>{actionError}</span>
            <button className={s.clearBtn} onClick={() => setActionError(null)} aria-label="Dismiss"><X size={14} /></button>
          </div>
        </div>
      )}

      <div className={s.statGrid}>
        <Stat icon={DoorOpen} label="Active rooms" value={rooms.length} foot="Open for booking" />
        <Stat icon={Users} label="Total seats" value={totalSeats} foot="Across all rooms" />
        <Stat icon={Building2} label="Licences" value={new Set(rooms.map((r) => r.license_type).filter(Boolean)).size} foot="Different software licences" />
      </div>

      {SHOW_ADD_ROOM && (
        <section className={s.section}>
          <div className={s.panelHeader}><h2 className={s.panelTitle}>Add a room</h2></div>
          <div className={s.toolbar}>
            <div style={{ flex: "1 1 280px" }}>
              <label className={s.fieldLabel} htmlFor="room-name">Room name</label>
              <input
                id="room-name"
                className={s.field}
                placeholder="e.g. VDR Room A – (DSG)"
                value={newRoom}
                onChange={(e) => setNewRoom(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addRoom()}
              />
            </div>
            <button className={s.btnPrimary} style={{ alignSelf: "flex-end" }} onClick={addRoom} disabled={!newRoom.trim() || addingRoom}>
              <Plus size={16} /> {addingRoom ? "Adding…" : "Add room"}
            </button>
          </div>
        </section>
      )}

      <section className={s.section} aria-labelledby="rooms-title">
        <div className={s.panelHeader}>
          <h2 id="rooms-title" className={s.panelTitle}>Room inventory <span className={s.countPill}>{filteredRooms.length}</span></h2>
          {rooms.length > 0 && <SearchBox value={searchQuery} onChange={setSearchQuery} placeholder="Search room, licence or type" />}
        </div>

        {filteredRooms.length === 0 ? (
          <div className={s.emptyState}>{searchQuery ? "No rooms match your search." : "No active rooms yet."}</div>
        ) : (
          <div className={s.roomGrid}>
            {filteredRooms.map((room) => (
              <article key={room.id} className={s.roomCard}>
                <div className={s.roomHead}>
                  <span className={s.quickIcon}><DoorOpen size={18} aria-hidden="true" /></span>
                  <div style={{ minWidth: 0 }}>
                    <h3 className={s.roomTitle}>{room.title}</h3>
                    <span className={s.cellSecondary}>Room ID {room.id}</span>
                  </div>
                </div>
                <dl className={s.dl}>
                  <Field row label="Licence">{licenceLabel(room.license_type)}</Field>
                  <Field row label="Room type">{room.room_type}</Field>
                  <Field row label="Capacity">{room.capacity ? `${room.capacity} people` : ""}</Field>
                  <Field row label="Per day"><span className={s.num}>{formatINR(room.full_day_rate)}</span></Field>
                  <Field row label="8 hours"><span className={s.num}>{formatINR(eightHourPrice(room))}</span></Field>
                </dl>
                <div className={s.roomFoot}>
                  <button className={s.btnOutlineDanger} onClick={() => setConfirmDelete(room)}><Trash2 size={14} /> Delete</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {confirmDelete && (
        <div className={s.overlay}>
          <div className={s.dialog} role="alertdialog" aria-modal="true" aria-labelledby="del-title">
            <h2 id="del-title" className={s.dialogTitle}>Delete this room?</h2>
            <p className={s.dialogText}>
              <strong>{confirmDelete.title}</strong> will be removed and can no longer be booked. This can't be undone.
            </p>
            <div className={s.dialogActions}>
              <button className={s.btn} onClick={() => setConfirmDelete(null)} autoFocus>Cancel</button>
              <button className={s.btnDanger} onClick={deleteRoom} disabled={deleting}>
                {deleting ? <><span className={s.spinner} /> Deleting…</> : "Delete room"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
