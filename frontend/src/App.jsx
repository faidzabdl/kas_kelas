import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { fmtPeriode } from './format.js';
import { useDebounce } from './hooks/useAction.js';
import { useAuth } from './hooks/useAuth.js';
import CardSummary from './components/CardSummary.jsx';
import PeriodePanel from './components/PeriodePanel.jsx';
import FormTambah from './components/FormTambah.jsx';
import ImportForm from './components/ImportForm.jsx';
import TableRekap from './components/TableRekap.jsx';
import LoginModal from './components/LoginModal.jsx';
import Toast from './components/Toast.jsx';
import { Button } from './components/ui.jsx';

export default function App() {
  const { isAdmin, login, logout } = useAuth();
  const [showLogin, setShowLogin] = useState(false);
  const [periode, setPeriode] = useState([]);
  const [periodeId, setPeriodeId] = useState(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const dq = useDebounce(q);
  const [toast, setToast] = useState(null);
  const reqId = useRef(0);
  const toastTimer = useRef();

  const notify = useCallback((type, message) => {
    setToast({ type, message });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    const onExpired = () => notify('error', 'Sesi login berakhir. Silakan login lagi.');
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [notify]);

  const loadPeriode = useCallback(async (selectId) => {
    const { data: list = [] } = await api.listPeriode();
    setPeriode(list);
    setPeriodeId((prev) => selectId ?? (list.some((p) => p.id === prev) ? prev : list[0]?.id ?? null));
  }, []);

  const loadRekap = useCallback(async (silent = false) => {
    if (!periodeId) { setData(null); setLoading(false); return; }
    const mine = ++reqId.current; // abaikan respons usang
    if (!silent) setLoading(true);
    try {
      const d = await api.rekap(periodeId, dq);
      if (mine === reqId.current) { setData(d); setError(''); }
    } catch (e) {
      if (mine === reqId.current) setError(e.message);
    } finally {
      if (mine === reqId.current) setLoading(false);
    }
  }, [periodeId, dq]);

  useEffect(() => {
    loadPeriode().catch((e) => { setError(e.message); setLoading(false); }).finally(() => setReady(true));
  }, [loadPeriode]);
  useEffect(() => { if (ready) loadRekap(); }, [ready, loadRekap]);

  // Menjalankan mutasi, tampilkan toast, lalu segarkan data tanpa kedipan skeleton.
  const mutate = async (fn, ok) => {
    try {
      const r = await fn();
      notify('ok', typeof ok === 'function' ? ok(r) : ok);
      await loadRekap(true);
      return true;
    } catch (e) {
      notify('error', e.message);
      return false;
    }
  };

  const periodeAktif = periode.find((p) => p.id === periodeId);
  const label = fmtPeriode(periodeAktif);

  const buatPeriode = async (tgl) => {
    try {
      const { data: p } = await api.buatPeriode(tgl);
      await loadPeriode(p.id);
      notify('ok', 'Periode berhasil dibuat.');
      return true;
    } catch (e) { notify('error', e.message); return false; }
  };

  const hapusPeriode = async () => {
    if (!window.confirm('Hapus periode ini? Data pembayaran di periode ini ikut terhapus.')) return;
    try {
      await api.hapusPeriode(periodeId);
      await loadPeriode();
      notify('ok', 'Periode dihapus.');
    } catch (e) { notify('error', e.message); }
  };

  const applyToggle = (prev, anggotaId, status, tanggalBayar, delta) => {
    if (!prev) return prev;
    const sudah = Math.max(0, prev.ringkasan.sudah_bayar + delta);
    return {
      ...prev,
      items: prev.items.map((x) => (x.anggota_id === anggotaId ? { ...x, status, tanggal_bayar: tanggalBayar } : x)),
      ringkasan: {
        ...prev.ringkasan,
        sudah_bayar: sudah,
        belum_bayar: Math.max(0, prev.ringkasan.total_anggota - sudah),
        total_kas: sudah * prev.ringkasan.iuran,
      },
    };
  };

  const toggle = async (it) => {
    const nextStatus = it.status === 'Sudah Bayar' ? 'Belum Bayar' : 'Sudah Bayar';
    const delta = nextStatus === 'Sudah Bayar' ? 1 : -1;
    const todayWIB = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

    // Optimistic update: ubah tampilan & ringkasan langsung tanpa menunggu server + loadRekap.
    setData((prev) => applyToggle(prev, it.anggota_id, nextStatus, nextStatus === 'Sudah Bayar' ? todayWIB : null, delta));
    try {
      const { data: updated } = await api.ubahStatus(periodeId, it.anggota_id, nextStatus);
      setData((prev) => applyToggle(prev, it.anggota_id, updated.status, updated.tanggal_bayar, 0));
      notify('ok', nextStatus === 'Sudah Bayar' ? `${it.nama} ditandai sudah bayar.` : 'Pembayaran dibatalkan.');
      return true;
    } catch (e) {
      setData((prev) => applyToggle(prev, it.anggota_id, it.status, it.tanggal_bayar, -delta));
      notify('error', e.message);
      return false;
    }
  };

  const editSiswa = async (id, nama) => {
    try {
      const { data: updated } = await api.ubahAnggota(id, nama);
      setData((prev) =>
        prev ? { ...prev, items: prev.items.map((x) => (x.anggota_id === id ? { ...x, nama: updated.nama } : x)) } : prev
      );
      notify('ok', 'Nama diperbarui.');
      return true;
    } catch (e) {
      notify('error', e.message);
      return false;
    }
  };

  const hapusSiswa = async (it) => {
    if (!window.confirm(`Hapus ${it.nama} dari kelas?`)) return false;
    const prevSnapshot = data;
    setData((prev) => {
      if (!prev) return prev;
      const total = Math.max(0, prev.ringkasan.total_anggota - 1);
      const sudah = Math.max(0, prev.ringkasan.sudah_bayar - (it.status === 'Sudah Bayar' ? 1 : 0));
      return {
        ...prev,
        items: prev.items.filter((x) => x.anggota_id !== it.anggota_id),
        paging: { ...prev.paging, total: Math.max(0, prev.paging.total - 1) },
        ringkasan: {
          ...prev.ringkasan,
          total_anggota: total,
          sudah_bayar: sudah,
          belum_bayar: Math.max(0, total - sudah),
          total_kas: sudah * prev.ringkasan.iuran,
        },
      };
    });
    try {
      await api.hapusAnggota(it.anggota_id);
      notify('ok', 'Siswa dihapus.');
      return true;
    } catch (e) {
      setData(prevSnapshot);
      notify('error', e.message);
      return false;
    }
  };

  return (
    <main className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">
      <header className="overflow-hidden rounded-2xl bg-slate-900 shadow-lg print:hidden">
  <img
    src="/bg.webp"
    alt="Banner SYNTEX_IF.A, Informatics Engineering"
    width="1843"
    height="800"
    decoding="async"
    fetchpriority="high"
    className="aspect-[16/9] w-full object-cover object-left sm:aspect-[1843/800] sm:object-center"
  />
  <div className="flex flex-col gap-3 p-5 text-white sm:flex-row sm:items-center sm:justify-between md:px-8">
    <div>
      <h1 className="text-xl font-bold md:text-2xl">Rekap uang kas kelas</h1>
      <p className="mt-1 text-sm text-slate-300">Kelola iuran, cek status pembayaran, dan unduh laporan mingguan.</p>
    </div>
    <div className="flex flex-wrap items-center gap-3">
      {isAdmin ? (
        <>
          <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300">Mode admin</span>
          <Button
            variant="ghost"
            onClick={() => {
              if (logout()) {
                notify('ok', 'Berhasil keluar.');
              }
            }}
          >
            Keluar
          </Button>
        </>
      ) : (
        <>
          <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-slate-300">Lihat saja</span>
          <Button variant="ghost" onClick={() => setShowLogin(true)}>Login admin</Button>
        </>
      )}
    </div>
  </div>
</header>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 print:hidden">
          <span>{error}</span>
          <Button variant="ghost" onClick={() => (ready ? loadRekap() : window.location.reload())}>Coba lagi</Button>
        </div>
      )}

      <div className={`grid gap-5 ${isAdmin ? 'md:grid-cols-2' : ''}`}>
        <PeriodePanel periode={periode} periodeId={periodeId} readOnly={!isAdmin} onPilih={setPeriodeId} onBuat={buatPeriode} onHapus={hapusPeriode} />
        {isAdmin && (
          <>
            <FormTambah onTambah={(nama) => mutate(() => api.tambahAnggota(nama), 'Siswa ditambahkan.')} />
            <ImportForm onImport={(t) => mutate(() => api.importAnggota(t), (r) => `${r.jumlah} siswa berhasil diimpor.`)} />
          </>
        )}
      </div>

      <CardSummary ringkasan={data?.ringkasan} periodeLabel={label} loading={loading || !ready} />

      {periodeId && (
        <TableRekap items={data?.items ?? []} loading={loading} q={q} onSearch={setQ} periodeLabel={label} readOnly={!isAdmin}
          onToggle={toggle}
          onEdit={editSiswa}
          onDelete={hapusSiswa} />
      )}
      {ready && !periodeId && !error && (
        <p className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500 print:hidden">
          {isAdmin ? 'Belum ada periode. Buat periode pertama lewat panel “Periode minggu”.' : 'Belum ada periode. Admin perlu membuatnya terlebih dahulu.'}
        </p>
      )}

      {showLogin && <LoginModal onClose={() => setShowLogin(false)} onLogin={async (pw) => { await login(pw); notify('ok', 'Login berhasil.'); }} />}
      <Toast toast={toast} />
    </main>
  );
}
