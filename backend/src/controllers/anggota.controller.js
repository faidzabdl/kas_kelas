import { supabase } from '../lib/supabase.js';
import { AppError, unwrap } from '../lib/http.js';
import { kunci } from '../lib/nama.js';

// Ambil semua nama yang sudah ada (jumlah siswa kelas kecil, jadi aman & cepat).
async function semuaNama() {
  const { data } = unwrap(await supabase.from('anggota').select('id, nama').limit(5000));
  return data;
}

export async function tambah(req, res) {
  const { nama } = req.valid.body;
  const ada = (await semuaNama()).find((a) => kunci(a.nama) === kunci(nama));
  if (ada) {
    throw new AppError(409, `Nama "${nama}" sudah ada (tersimpan sebagai "${ada.nama}").`, { duplikat: [ada.nama] });
  }
  const { data } = unwrap(await supabase.from('anggota').insert({ nama }).select('id, nama').single());
  res.status(201).json({ data });
}

export async function importMassal(req, res) {
  const daftar = req.valid.body.daftar_nama;
  const tersimpan = new Map((await semuaNama()).map((a) => [kunci(a.nama), a.nama]));

  const sudahAda = [];
  const dobelDiDaftar = [];
  const terlihat = new Set();
  for (const nama of daftar) {
    const k = kunci(nama);
    if (tersimpan.has(k)) sudahAda.push(nama);
    else if (terlihat.has(k)) dobelDiDaftar.push(nama);
    terlihat.add(k);
  }

  // Satu saja bermasalah -> batalkan semuanya, tidak ada yang ditambahkan.
  if (sudahAda.length || dobelDiDaftar.length) {
    const tampil = (arr) => (arr.length > 10 ? `${arr.slice(0, 10).join(', ')}, dan ${arr.length - 10} lainnya` : arr.join(', '));
    const bagian = [];
    if (sudahAda.length) bagian.push(`Sudah ada di data: ${tampil(sudahAda)}.`);
    if (dobelDiDaftar.length) bagian.push(`Dobel di dalam daftar: ${tampil(dobelDiDaftar)}.`);
    throw new AppError(409, `Tidak ada nama yang ditambahkan. ${bagian.join(' ')}`, {
      duplikat: { sudah_ada: sudahAda, dobel_di_daftar: dobelDiDaftar },
    });
  }

  const rows = daftar.map((nama) => ({ nama }));
  const { data } = unwrap(await supabase.from('anggota').insert(rows).select('id'));
  res.status(201).json({ jumlah: data.length });
}

export async function ubah(req, res) {
  const { id } = req.valid.params;
  const { nama } = req.valid.body;
  // Abaikan baris milik sendiri, jadi mengubah "faidz" -> "Faidz" (perbaiki huruf besar) tetap boleh.
  const ada = (await semuaNama()).find((a) => Number(a.id) !== id && kunci(a.nama) === kunci(nama));
  if (ada) {
    throw new AppError(409, `Nama "${nama}" sudah dipakai siswa lain (tersimpan sebagai "${ada.nama}").`, { duplikat: [ada.nama] });
  }
  const { data } = unwrap(
    await supabase.from('anggota').update({ nama }).eq('id', id).select('id, nama').maybeSingle()
  );
  if (!data) throw new AppError(404, 'Siswa tidak ditemukan.');
  res.json({ data });
}

export async function hapus(req, res) {
  const { data } = unwrap(
    await supabase.from('anggota').delete().eq('id', req.valid.params.id).select('id')
  );
  if (!data.length) throw new AppError(404, 'Siswa tidak ditemukan.');
  res.json({ ok: true }); // rekap ikut terhapus via ON DELETE CASCADE
}
