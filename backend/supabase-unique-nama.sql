-- Pengaman terakhir di database (mencegah dobel kalau dua request masuk bersamaan).
-- 1) Cek dulu apakah sudah ada nama kembar (case-insensitive). Harus kosong:
select lower(trim(nama)) as nama_kunci, count(*) 
from anggota group by 1 having count(*) > 1;

-- 2) Kalau hasil di atas kosong, jalankan:
create unique index if not exists anggota_nama_lower_uniq
  on anggota (lower(trim(nama)));
