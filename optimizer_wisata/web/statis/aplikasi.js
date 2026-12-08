"use strict";

// Halaman menyiapkan permintaan dan menampilkan hasilnya. Seluruh perhitungan
// berjalan di peladen, memakai modul Python yang sama dengan yang dipakai pada
// percobaan, sehingga angka di layar sama dengan angka di Bab IV.

const el = (id) => document.getElementById(id);

const WARNA = ["#a27c57", "#2b3b44", "#2f7d57", "#a8402c", "#5b4a8c"];

let keterangan = null;
let peta = null, lapisan = null;
let bungkusHasil = null;
let kunciAktif = null;
// Diisi kendali kunci dan tolak pada halaman hasil; sampai itu ada keduanya
// tetap kosong dan permintaan dikirim tanpa penguncian.
let dikunci = new Set();
let ditolak = new Set();

// ------------------------------------------------------------ pembantu
const rupiah = (n) =>
  n === null || n === undefined ? "-" : "Rp" + Math.round(n).toLocaleString("id-ID");

function jam(menit) {
  if (menit === null || menit === undefined) return "-";
  const j = Math.floor(menit / 60), m = Math.round(menit % 60);
  return String(j).padStart(2, "0") + "." + String(m).padStart(2, "0");
}

function durasiTeks(menit) {
  const j = Math.floor(menit / 60), m = Math.round(menit % 60);
  if (j && m) return `${j} jam ${m} mnt`;
  if (j) return `${j} jam`;
  return `${m} mnt`;
}

const angkaDari = (t) => {
  const b = String(t).replace(/[^\d]/g, "");
  return b ? parseInt(b, 10) : 0;
};

const aman = (t) =>
  String(t).replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function tanggalIndo(iso) {
  const hariNama = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const bulanNama = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
                     "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d)) return iso;
  return `${hariNama[d.getDay()]}, ${d.getDate()} ${bulanNama[d.getMonth()]}`;
}

// ------------------------------------------------------------ navigasi
function pindah(nama) {
  for (const n of ["beranda", "rencana", "proses", "hasil", "galat", "profil"]) {
    el("layar-" + n).classList.toggle("sembunyi", n !== nama);
  }
  const navAktif = nama === "beranda" || nama === "profil" ? nama : "rencana";
  document.querySelectorAll(".nav a").forEach((a) => {
    a.classList.toggle("aktif", a.dataset.pindah === navAktif);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-pindah]");
  if (!t) return;
  e.preventDefault();
  pindah(t.dataset.pindah);
});

// ------------------------------------------------------------ keterangan awal
async function muatKeterangan() {
  const r = await fetch("/api/keterangan");
  const isi = await r.json();
  if (!r.ok) throw new Error(isi.galat || "gagal memuat keterangan");
  keterangan = isi;

  el("pilihan-kota").innerHTML = isi.kota.map((k) => `
    <label><input type="checkbox" name="kota" value="${aman(k)}" checked>
      <span>${aman(k)}</span></label>`).join("");

  // Batas atas jumlah minimum diambil dari jumlah kandidat kategori itu
  // sendiri, bukan dari satu angka tetap. Sebelumnya seluruh kategori
  // dibatasi 9, padahal hanya satu kategori yang memang berisi 9 destinasi.
  el("pilihan-kategori").innerHTML = isi.kategori.map((k) => {
    const maks = (isi.kategori_jumlah || {})[k] || 1;
    return `
    <div class="kategori-item">
      <input type="checkbox" class="kat-centang" value="${aman(k)}">
      <span class="nama-kat">${aman(k)}</span>
      <span class="kat-batas">
        <span class="min-label">Min.</span>
        <span class="mini-cacah">
          <button type="button" data-min="-1">&minus;</button>
          <input type="number" class="kat-min" value="1" min="0" max="${maks}"
                 title="Tersedia ${maks} destinasi pada kategori ini" readonly>
          <button type="button" data-min="1">+</button>
        </span>
        <span class="min-label">Maks.</span>
        <input type="number" class="kat-maks" min="0" max="${maks}" placeholder="&ndash;"
               title="Paling banyak berapa destinasi dari kategori ini. Kosong berarti tanpa batas.">
      </span>
    </div>`;
  }).join("");

  // Ketiga profil dicentang sebagai perilaku bawaan, sesuai Subbab 3.1.3.
  // Pengguna boleh melepas profil yang tidak diperlukan supaya proses lebih
  // singkat, tetapi nilai bobotnya tetap ditentukan program.
  el("pilih-profil").innerHTML = isi.profil.map((p) => `
    <label><input type="checkbox" name="profil" value="${p.kunci}" checked>
      <span><span class="nama">${aman(p.nama)}
        <span class="waktu-profil" data-waktu="${p.kunci}"></span></span>
        <span class="jelas">${aman((PENJELASAN_PROFIL[p.kunci] || {}).inti || "")}</span></span>
    </label>`).join("");
  gambarPenjelasanProfil();


  const istirahat = isi.istirahat || [];
  el("keterangan-istirahat").textContent = istirahat.length
    ? "Tidak ada kunjungan dijadwalkan pada jam istirahat "
      + istirahat.map((r) => `${jam(r.mulai)}–${jam(r.selesai)}`).join(" dan ")
      + ". Perjalanan tetap boleh berlangsung pada jam itu."
    : "";

  siapkanTambahDestinasi();

  // Pemilih tanggal dibatasi pada jangkauan ramalan Open-Meteo, sebab di luar
  // rentang itu peladen jatuh kembali ke snapshot cuaca pada berkas Excel.
  if (isi.tanggal_min) el("tanggal").min = isi.tanggal_min;
  if (isi.tanggal_maks) el("tanggal").max = isi.tanggal_maks;
  el("tanggal").value = isi.tanggal_awal || "";

  // Jam dipilih dari daftar, bukan diketik. Jam mulai 0 sampai 23, jam selesai
  // 1 sampai 24, mengikuti batas yang sama dengan isian angka sebelumnya.
  const jamPilihan = (dari, sampai) => {
    let keluar = "";
    for (let j = dari; j <= sampai; j += 1) {
      const label = String(j).padStart(2, "0") + ".00";
      keluar += `<option value="${j}">${label}</option>`;
    }
    return keluar;
  };
  el("jam-mulai").innerHTML = jamPilihan(0, 23);
  el("jam-selesai").innerHTML = jamPilihan(1, 24);
  el("jam-mulai").value = Math.round(isi.mulai_menit / 60);
  el("jam-selesai").value = Math.round(
    (isi.selesai_menit != null ? isi.selesai_menit : isi.mulai_menit + isi.kuota_menit) / 60);
  el("kuota").value = Math.round(isi.kuota_menit);
  el("jeda").value = Math.round(isi.jeda_bawaan ?? 15);
  perbaruiKetMetode();

  const m = isi.matriks;
  el("keterangan-dataset").textContent =
    `${isi.jumlah_destinasi} destinasi dan ${isi.jumlah_akomodasi} akomodasi. ` +
    (m ? `Jarak dari jaringan jalan OpenRouteService, diambil ${m.diambil}.`
       : "Jarak masih taksiran dari koordinat.");

  el("pita-angka").innerHTML = `
    <div><b>${isi.jumlah_destinasi}</b>destinasi terkurasi</div>
    <div><b>${isi.jumlah_akomodasi}</b>pilihan akomodasi</div>
    <div><b>2</b>kota, Semarang dan Solo</div>
    <div><b>${m ? "14.280" : "-"}</b>pasangan rute jaringan jalan</div>`;

  perbaruiRingkasan();
}

// ------------------------------------------------------------ formulir
function minatTerpilih() {
  const hasil = {};
  document.querySelectorAll(".kategori-item").forEach((d) => {
    // Dijaga terhadap elemen berkelas sama yang bukan baris kategori.
    const c = d.querySelector(".kat-centang");
    const m = d.querySelector(".kat-min");
    if (c && m && c.checked) hasil[c.value] = parseInt(m.value, 10) || 0;
  });
  return hasil;
}
// Batas maksimum dibaca dari setiap baris kategori, dicentang atau tidak.
// Kolom kosong berarti kategori itu tidak dibatasi.
function maksimumTerpilih() {
  const hasil = {};
  document.querySelectorAll(".kategori-item").forEach((d) => {
    const c = d.querySelector(".kat-centang");
    const x = d.querySelector(".kat-maks");
    if (c && x && x.value.trim() !== "") hasil[c.value] = Math.max(0, parseInt(x.value, 10) || 0);
  });
  return hasil;
}

// Penjelasan ketiga profil untuk halaman Profil Bobot. Artinya mengikuti
// Subbab 3.1.3, contoh angkanya Tabel 4.1 dan Subbab 4.2.3.3. Nilai bobotnya
// tidak ditulis di sini, melainkan diambil dari peladen.
const PENJELASAN_PROFIL = {
  hemat: {
    inti: "Pengeluaran serendah mungkin",
    isi: `Perhatian terbesar diberikan pada biaya akomodasi dan biaya transportasi,
      sehingga sistem memilih akomodasi yang lebih murah dan rute yang lebih pendek,
      dengan sedikit mengorbankan skor destinasi.`,
    cocok: "Anggaran ketat, atau ingin menyisakan uang untuk makan, oleh-oleh, dan keperluan lain.",
    contoh: `Rata-rata biaya Rp870.653 dengan skor total 154,74 dari 19,0 destinasi.
      Dibandingkan Seimbang, biayanya 29,8 persen lebih rendah, sedangkan skornya
      hanya 2,8 persen lebih rendah.`,
  },
  seimbang: {
    inti: "Mutu dan biaya sama penting",
    isi: `Perhatian dibagi sama besar antara mutu destinasi dan akomodasi di satu sisi
      dan biaya di sisi lain. Hasilnya berada di antara Hemat dan Maksimal Pengalaman.`,
    cocok: "Belum yakin mana yang lebih penting, atau ingin satu rencana yang wajar dari kedua sisi.",
    contoh: "Rata-rata biaya Rp1.240.457 dengan skor total 159,14 dari 19,4 destinasi.",
  },
  maksimal: {
    inti: "Tempat terbaik selama anggaran cukup",
    isi: `Perhatian terbesar diberikan pada mutu destinasi dan mutu akomodasi,
      sehingga sistem cenderung memilih destinasi dan akomodasi berskor tinggi
      selama anggaran masih mencukupi.`,
    cocok: "Anggaran longgar dan ingin pengalaman sebaik mungkin.",
    contoh: `Rata-rata biaya Rp1.268.044 dengan skor total 160,32 dari 19,6 destinasi.
      Dibandingkan Seimbang, skornya 0,7 persen lebih tinggi dengan biaya 2,2 persen
      lebih tinggi.`,
  },
};
const NAMA_SUKU = [
  ["lambda1", "Mutu destinasi"], ["lambda2", "Mutu akomodasi"],
  ["lambda3", "Biaya akomodasi"], ["lambda4", "Biaya transportasi"],
];

function gambarPenjelasanProfil() {
  const wadah = el("profil-jelas");
  if (!wadah || !keterangan) return;
  wadah.innerHTML = keterangan.profil.map((p) => {
    const j = PENJELASAN_PROFIL[p.kunci] || {};
    const persen = (x) => Math.round(x * 100);
    const mutu = persen(p.bobot.lambda1 + p.bobot.lambda2);
    const batang = NAMA_SUKU.map(([k, label]) => `
      <div class="bobot-baris">
        <span>${label}</span>
        <span class="bobot-batang"><span style="width:${persen(p.bobot[k])}%"
          class="${k === "lambda1" || k === "lambda2" ? "mutu" : "biaya"}"></span></span>
        <span class="angka">${persen(p.bobot[k])}%</span>
      </div>`).join("");
    return `<div class="kartu-blok profil-jelas-kartu">
      <h2 class="blok-judul">${aman(p.nama)}</h2>
      <p class="profil-inti">${aman(j.inti || "")}</p>
      <div class="bobot-ringkas">Mutu ${mutu}% &middot; Biaya ${100 - mutu}%</div>
      ${batang}
      <p>${j.isi || ""}</p>
      <p><b>Cocok bila:</b> ${j.cocok || ""}</p>
      <p class="bantu"><b>Contoh pengujian:</b> ${j.contoh || ""}</p>
    </div>`;
  }).join("");
  perbaruiPerkiraan();
}

// Lama proses dibulatkan ke 5 detik di bawah satu menit dan ke 10 detik di
// atasnya, sebab angka ini perkiraan, bukan janji.
function lamaTeks(s) {
  if (s < 1) return "kurang dari 1 detik";
  const r = s < 60 ? Math.ceil(s / 5) * 5 : Math.round(s / 10) * 10;
  if (r < 60) return `${r} detik`;
  const m = Math.floor(r / 60), d = r % 60;
  return d ? `${m} menit ${d} detik` : `${m} menit`;
}
function durasiJalan(s) {
  s = Math.floor(s);
  return s < 60 ? `${s} detik` : `${Math.floor(s / 60)} menit ${s % 60} detik`;
}
function profilTerpilih() {
  return [...document.querySelectorAll('input[name="profil"]:checked')].map((c) => c.value);
}
// Ukuran soal dihitung sama dengan peladen: jumlah hari dikali rata-rata
// kandidat per kota. Kandidatnya mengikuti penyaringan peladen, yaitu kota
// yang dipilih dan, bila ada kategori minat, kategori minat beserta kategori
// yang diberi maksimum.
function ukuranSoal() {
  if (!keterangan) return 0;
  const kota = [...document.querySelectorAll('input[name="kota"]:checked')].map((c) => c.value);
  const minat = Object.keys(minatTerpilih());
  const kat = minat.length ? new Set([...minat, ...Object.keys(maksimumTerpilih())]) : null;
  const kandidat = (keterangan.destinasi || []).filter((d) =>
    kota.includes(d.kota) && (!kat || kat.has(d.kategori)));
  const tambahan = destinasiTambahan.filter((d) => kota.includes(d.kota));
  const n = kandidat.length + tambahan.length;
  const nKota = new Set([...kandidat, ...tambahan].map((d) => d.kota)).size;
  return nKota ? (parseInt(el("hari").value, 10) || 1) * n / nKota : 0;
}
// Perkiraan berasal dari peladen: detik per satuan ukuran soal untuk tiap
// metode, diperbarui dari jalan sebelumnya. Angkanya sama untuk ketiga profil,
// sebab lama satu profil bergantung pada seed, bukan pada profilnya.
function lamaPerProfil(metode) {
  const k = keterangan && keterangan.perkiraan;
  if (!k) return 0;
  const laju = metode === "banding" ? k.pso + k.cws : k[metode];
  return laju * ukuranSoal();
}
function lamaTotal(metode, daftar) {
  const k = keterangan && keterangan.perkiraan;
  if (!k || !daftar.length) return 0;
  return k.tambahan + daftar.length * lamaPerProfil(metode);
}
const LABEL_METODE = {
  pso: "PSO \u00b7 teliti (bawaan)",
  cws: "CWS \u00b7 cepat",
  banding: "Bandingkan PSO dan CWS",
};
function perbaruiPerkiraan() {
  if (!keterangan || !keterangan.perkiraan) return;
  const daftar = profilTerpilih();
  const hitung = daftar.length ? daftar : keterangan.profil.map((p) => p.kunci);
  const m = el("metode");
  // Setiap pilihan metode menampilkan perkiraannya untuk profil yang sedang
  // dicentang, sehingga angkanya berubah tiap kali profil ditambah atau dilepas.
  [...m.options].forEach((o) => {
    o.textContent = `${LABEL_METODE[o.value]} \u00b7 \u00b1${lamaTeks(lamaTotal(o.value, hitung))}`;
  });
  const perProfil = lamaTeks(lamaPerProfil(m.value));
  document.querySelectorAll("[data-waktu]").forEach((x) => {
    x.textContent = `\u00b7 ${perProfil}`;
  });
  const ket = el("perkiraan-ket");
  if (ket) ket.textContent = daftar.length
    ? `Perkiraan waktu: sekitar ${lamaTeks(lamaTotal(m.value, daftar))} untuk ` +
      `${daftar.length} profil, termasuk memuat dataset. Bergantung pada jumlah kota, ` +
      `lama perjalanan, dan kecepatan perangkat.`
    : "Pilih sekurang-kurangnya satu profil.";
}

// Keterangan metode di bawah tombol. Angka parameter PSO diambil dari
// peladen, sehingga yang tertulis sama dengan yang dijalankan.
function perbaruiKetMetode() {
  const p = (keterangan && keterangan.pso) || {};
  const ket = {
    pso: `Particle Swarm Optimization, metode utama. ${p.partikel ?? "-"} partikel
      mencari bersama sampai ${p.iterasi ?? "-"} iterasi, dan berhenti lebih awal bila
      ${p.sabar ?? "-"} iterasi berturut-turut tidak membaik. Paling teliti, tetapi
      paling lama.`,
    cws: `Clarke-Wright Savings. Rute disusun sekali jalan dengan menggabungkan
      destinasi yang paling menghemat waktu tempuh, tanpa pencarian berulang.
      Jauh lebih cepat, tetapi hasilnya umumnya di bawah PSO.`,
    banding: `Menjalankan PSO dan CWS pada setiap profil, lalu menampilkan
      keduanya berdampingan. Waktunya sama dengan PSO ditambah sedikit.`,
  };
  const m = el("metode");
  if (m && el("metode-ket")) el("metode-ket").textContent = ket[m.value] || "";
  perbaruiPerkiraan();
}

function perbaruiRingkasan() {
  const kota = [...document.querySelectorAll('input[name="kota"]:checked')].map((c) => c.value);
  el("r-kota").textContent = kota.length ? kota.join(" & ") : "Menunggu pilihan";
  el("r-hari").textContent = el("hari").value + " Hari";
  el("r-jam").textContent =
    `${jam(el("jam-mulai").value * 60)} - ${jam(el("jam-selesai").value * 60)}`;
  el("r-anggaran").textContent = rupiah(angkaDari(el("anggaran").value));

  const minat = minatTerpilih();
  const maksimum = maksimumTerpilih();
  const kunci = [...new Set([...Object.keys(minat), ...Object.keys(maksimum)])].sort();
  const batas = (k) => [
    k in minat ? `min ${minat[k]}` : "",
    k in maksimum ? `maks ${maksimum[k]}` : "",
  ].filter(Boolean).join(", ");
  el("r-fokus").innerHTML = kunci.length
    ? kunci.map((k) => `<span class="cip">${aman(k)} (${batas(k)})</span>`).join("")
    : `<span class="cip">Semua kategori</span>`;
  perbaruiKetMetode();

  const pilihan = profilTerpilih();
  const daftar = el("daftar-profil");
  if (daftar && keterangan) {
    const dipakai = keterangan.profil.filter((p) => pilihan.includes(p.kunci));
    daftar.innerHTML = dipakai.length
      ? dipakai.map((p) => `<span class="cip">${aman(p.nama)}</span>`).join("")
      : `<span class="cip">Belum ada profil</span>`;
  }

  const n = kota.length;
  el("bantu-kota").textContent = n === 2
    ? "Kedua kota dipilih, sehingga itinerary wajib mencakup keduanya."
    : n === 1 ? "Perjalanan satu kota." : "Pilih sekurang-kurangnya satu kota.";
}

document.addEventListener("input", (e) => {
  if (e.target.id === "anggaran") {
    const n = angkaDari(e.target.value);
    e.target.value = n ? n.toLocaleString("id-ID") : "";
  }
  perbaruiRingkasan();
});
document.addEventListener("change", perbaruiRingkasan);

document.addEventListener("click", (e) => {
  const cacah = e.target.closest("[data-ubah]");
  if (cacah) {
    const i = el("hari");
    i.value = Math.min(7, Math.max(1, parseInt(i.value, 10) + parseInt(cacah.dataset.ubah, 10)));
    perbaruiRingkasan();
  }
  const mini = e.target.closest("[data-min]");
  if (mini) {
    const i = mini.parentElement.querySelector(".kat-min");
    // Batasnya dibaca dari atribut max kolom itu, yang sudah diisi menurut
    // jumlah kandidat kategorinya, supaya tidak ada angka tetap kedua di sini
    // yang bisa bergeser dari yang satu.
    const maks = parseInt(i.max, 10) || 1;
    i.value = Math.min(maks, Math.max(0, parseInt(i.value, 10) + parseInt(mini.dataset.min, 10)));
    const c = mini.closest(".kategori-item").querySelector(".kat-centang");
    if (!c.checked) c.checked = true;
    perbaruiRingkasan();
  }
});
function kumpulkan() {
  return {
    kota: [...document.querySelectorAll('input[name="kota"]:checked')].map((c) => c.value),
    minat: minatTerpilih(),
    maksimum: maksimumTerpilih(),
    jeda: el("jeda").value === "" ? null : parseFloat(el("jeda").value),
    hari: parseInt(el("hari").value, 10),
    anggaran: angkaDari(el("anggaran").value),
    profil: profilTerpilih(),
    metode: el("metode").value,
    // Keduanya hanya dikirim bila benar-benar diisi. Kosong berarti seednya
    // diundi dari jam, sehingga tiap permintaan memberi rencana yang berbeda.
    seed: parseInt(el("seed").value, 10) || null,
    pengguna: parseInt(el("pengguna").value, 10) || null,
    beta: parseInt(el("kuota").value, 10) || null,
    tanggal: el("tanggal").value || null,
    jam_mulai: parseInt(el("jam-mulai").value, 10),
    jam_selesai: parseInt(el("jam-selesai").value, 10),
    cuaca: el("cuaca").checked ? 1 : 0,
    destinasi_tambahan: destinasiTambahan,
    kunci: [...dikunci],
    tolak: [...ditolak],
  };
}

// ------------------------------------------------------------ kirim
function tampilkanGalat(pesan, jejak) {
  el("galat-isi").innerHTML =
    `<strong>Gagal menyusun itinerary.</strong><p>${aman(pesan)}</p>` +
    (jejak ? `<pre>${aman(jejak)}</pre>` : "");
  pindah("galat");
}
async function kirim(ev) {
  if (ev) ev.preventDefault();
  const minta = kumpulkan();
  if (!minta.kota.length) return tampilkanGalat("Pilih sekurang-kurangnya satu kota.");
  if (minta.anggaran < 100000)
    return tampilkanGalat("Anggaran terlalu kecil untuk satu malam akomodasi.");
  for (const [k, maks] of Object.entries(minta.maksimum)) {
    if (k in minta.minat && minta.minat[k] > maks)
      return tampilkanGalat(`Kategori ${k}: minimum ${minta.minat[k]} lebih besar daripada maksimum ${maks}.`);
  }
  if (minta.jeda !== null && !(minta.jeda >= 0 && minta.jeda <= 120))
    return tampilkanGalat("Waktu luang per destinasi harus antara 0 dan 120 menit.");
  if (!minta.profil.length)
    return tampilkanGalat("Pilih sekurang-kurangnya satu profil bobot.");
  jalanMulai = Date.now();
  jalanPerkiraan = lamaTotal(minta.metode, minta.profil);
  tulisWaktuProses();

  el("tombol-jalan").disabled = true;
  el("tahap").textContent = "mengirim permintaan";
  el("bilah-isi").style.width = "3%";
  tandaiTahap(0);
  pindah("proses");

  try {
    const r = await fetch("/api/jalankan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(minta),
    });
    const isi = await r.json();
    if (!r.ok) throw new Error(isi.galat || "peladen menolak permintaan");
    await tunggu(isi.id);
  } catch (g) {
    tampilkanGalat(g.message);
  } finally {
    el("tombol-jalan").disabled = false;
  }
}
function tandaiTahap(ke) {
  [...el("tahap-daftar").children].forEach((li, i) => {
    li.classList.toggle("selesai", i < ke);
    li.classList.toggle("jalan", i === ke);
  });
}
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
// Perkiraan lama proses ditampilkan selama menunggu, berdampingan dengan
// waktu yang sudah berjalan, supaya pengguna tahu kira-kira berapa lama lagi.
let jalanMulai = 0, jalanPerkiraan = 0;
function tulisWaktuProses() {
  const x = el("proses-waktu");
  if (!x) return;
  const lewat = (Date.now() - jalanMulai) / 1000;
  x.textContent = (jalanPerkiraan ? `Perkiraan sekitar ${lamaTeks(jalanPerkiraan)} \u00b7 ` : "") +
    `sudah berjalan ${durasiJalan(lewat)}`;
}
async function tunggu(id) {
  for (;;) {
    await tidur(900);
    const r = await fetch(`/api/status?id=${encodeURIComponent(id)}`);
    const isi = await r.json();
    if (!r.ok) throw new Error(isi.galat || "pekerjaan hilang");

    if (isi.status === "berjalan") {
      tulisWaktuProses();
      el("tahap").textContent = isi.tahap || "berjalan";
      const b = isi.bagian || 0;
      el("bilah-isi").style.width = Math.round(b * 100) + "%";
      tandaiTahap(b < 0.06 ? 0 : b < 0.1 ? 1 : b < 0.98 ? 2 : 3);
      continue;
    }
    if (isi.status === "gagal") return tampilkanGalat(isi.galat, isi.jejak);
    // Perkiraan diperbarui peladen sesudah tiap jalan, jadi angka pada
    // formulir ikut menyesuaikan kecepatan perangkat ini.
    if (isi.perkiraan && keterangan) {
      keterangan.perkiraan = isi.perkiraan;
      perbaruiPerkiraan();
    }
    gambarHasil(isi);
    return;
  }
}

// ------------------------------------------------------------ hasil
function gambarHasil(bungkus) {
  bungkusHasil = bungkus;
  const nama = bungkus.urutan || Object.keys(bungkus.hasil);
  if (!kunciAktif || !bungkus.hasil[kunciAktif]) kunciAktif = nama[0];

  const bar = el("profil-bar");
  bar.classList.toggle("sembunyi", nama.length < 2);
  if (nama.length >= 2) {
    // Z ketiga profil berasal dari fungsi objektif yang berbeda, sebab bobot
    // lambda pada (2.1) berbeda, sehingga tidak sebanding antarprofil. Yang
    // ditandai hanya besaran berdimensi: skor total dan biaya total.
    const unggul = (ambil, lebihBaik) => nama.reduce((a, b) =>
      lebihBaik(ambil(bungkus.hasil[b]), ambil(bungkus.hasil[a])) ? b : a);
    const skorTertinggi = unggul((h) => h.skor_total, (x, y) => x > y);
    const biayaTermurah = unggul((h) => h.biaya.total, (x, y) => x < y);
    bar.innerHTML = nama.map((n) => {
      const h = bungkus.hasil[n];
      return `<button type="button" class="profil-kartu" data-profil="${n}">
        <span class="pk-nama">${aman(h.profil)} &middot; ${aman(h.metode)}</span>
        <span class="pk-z" title="Nilai objektif profil ini. Tidak sebanding antarprofil karena bobotnya berbeda.">${h.Z.toFixed(4)}</span>
        <span class="pk-rinci">${h.jumlah_destinasi} destinasi &middot;
          skor ${h.skor_total.toFixed(1)} &middot;
          ${rupiah(h.biaya.total)}</span>
        ${n === skorTertinggi ? '<span class="pk-tandai">skor tertinggi</span>' : ""}
        ${n === biayaTermurah ? '<span class="pk-tandai">biaya termurah</span>' : ""}
      </button>`;
    }).join("");
    bar.querySelectorAll("[data-profil]").forEach((b) =>
      b.addEventListener("click", () => { kunciAktif = b.dataset.profil; gambarSatu(); }));
  }

  pindah("hasil");
  gambarSatu();
}
function gambarSatu() {
  const b = bungkusHasil, h = b.hasil[kunciAktif];

  el("profil-bar").querySelectorAll("[data-profil]").forEach((x) =>
    x.classList.toggle("aktif", x.dataset.profil === kunciAktif));

  // ---------------------------------------------------- pita dan kepala
  const pita = el("pita-berhasil");
  pita.classList.toggle("gagal", !h.layak);
  el("pita-judul").textContent = h.layak
    ? "Itinerary berhasil dibuat" : "Itinerary belum memenuhi seluruh batasan";
  el("pita-teks").textContent = h.layak
    ? `Disusun dengan ${h.metode} pada profil ${h.profil}.`
    : "Beberapa batasan masih dilanggar. Rinciannya ada pada catatan di bawah.";
  el("hasil-sub").textContent =
    `Eksplorasi ${h.kota.join(" & ")} · ${b.hari} hari · profil ${h.profil}`;

  // ---------------------------------------------------- kartu statistik
  const sisa = b.anggaran - h.biaya.total;
  el("statistik").innerHTML = `
    <div class="stat">
      <div class="ikon">&#128197;</div><div class="label">Durasi</div>
      <div class="nilai">${b.hari} Hari</div>
      <div class="catat">${h.hari.length ? tanggalIndo(h.hari[0].tanggal) : ""} &ndash;
        ${h.hari.length ? tanggalIndo(h.hari[h.hari.length - 1].tanggal) : ""}</div>
    </div>
    <div class="stat">
      <div class="ikon">&#128506;</div><div class="label">Total jarak</div>
      <div class="nilai">${h.total_jarak.toFixed(0)} km</div>
      <div class="catat">waktu tempuh ${durasiTeks(h.total_tempuh)}</div>
    </div>
    <div class="stat">
      <div class="ikon">&#128205;</div><div class="label">Destinasi</div>
      <div class="nilai">${h.jumlah_destinasi} Lokasi</div>
      <div class="catat">dari ${h.destinasi_kandidat} kandidat</div>
    </div>
    <div class="stat ${sisa >= 0 ? "" : "buruk"}">
      <div class="ikon">&#128181;</div><div class="label">Estimasi biaya</div>
      <div class="nilai">${rupiah(h.biaya.total)}</div>
      <div class="catat">${sisa >= 0 ? "sisa " + rupiah(sisa)
                                     : "melampaui " + rupiah(-sisa)}</div>
    </div>`;

  gambarJadwal(h);
  gambarBiaya(h);
  gambarTeknis(h);
  if (!el("isi-peta").classList.contains("sembunyi")) gambarPeta(h);
}

// ---------------------------------------------------------- tab jadwal
function gambarBiaya(h) {
  const k = h.komponen, b = h.biaya;
  el("isi-biaya").innerHTML = `
    <div class="kartu-blok">
      <h2 class="blok-judul">Rincian biaya</h2>
      <table class="tabel">
        <tr><th>Pos</th><th class="angka">Jumlah</th></tr>
        <tr><td>Tiket masuk destinasi</td><td class="angka">${rupiah(b.tiket)}</td></tr>
        <tr><td>Akomodasi ${h.akomodasi.length} malam</td>
            <td class="angka">${rupiah(b.akomodasi)}</td></tr>
        <tr><td>Transportasi</td><td class="angka">${rupiah(b.transportasi)}</td></tr>
        <tr class="jumlah"><td>Total</td><td class="angka">${rupiah(b.total)}</td></tr>
      </table>
    </div>
    <div class="kartu-blok">
      <h2 class="blok-judul">Akomodasi per malam</h2>
      <table class="tabel">
        <tr><th>Malam</th><th>Akomodasi</th><th class="angka">Harga</th></tr>
        ${h.akomodasi.map((a) => `<tr><td>Malam ${a.malam}</td>
          <td>${aman(a.nama || "-")}</td>
          <td class="angka">${rupiah(a.harga)}</td></tr>`).join("")}
      </table>
    </div>
    <div class="kartu-blok">
      <h2 class="blok-judul">Komponen fungsi objektif</h2>
      <table class="tabel">
        <tr><th>Komponen</th><th>Lambang</th><th class="angka">Nilai asli</th></tr>
        <tr><td>Total skor destinasi</td><td>L<sub>P</sub></td>
            <td class="angka">${k.L_P.toFixed(4)}</td></tr>
        <tr><td>Total skor akomodasi</td><td>L<sub>H</sub></td>
            <td class="angka">${k.L_H.toFixed(4)}</td></tr>
        <tr><td>Biaya akomodasi</td><td>C<sub>H</sub></td>
            <td class="angka">${rupiah(k.C_H)}</td></tr>
        <tr><td>Biaya transportasi</td><td>C<sub>T</sub></td>
            <td class="angka">${rupiah(k.C_T)}</td></tr>
        <tr class="jumlah"><td>Nilai objektif</td><td>Z</td>
            <td class="angka">${h.Z.toFixed(6)}</td></tr>
      </table>
      <p class="bantu">Keempat komponen dinormalkan min-max lebih dahulu, sehingga Z
        tidak bersatuan dan selalu berada antara nol dan satu. Nilai pada tabel ini
        adalah nilai asli sebelum dinormalkan.</p>
    </div>`;
}
function gambarTeknis(h) {
  const bo = h.bobot || {};
  el("teknis-isi").innerHTML = `
    <table class="tabel">
      <tr><td>Metode</td><td class="angka">${aman(h.metode)}</td></tr>
      <tr><td>Profil bobot</td><td class="angka">${aman(h.profil)}</td></tr>
      <tr><td>Bobot &lambda;<sub>1</sub>..&lambda;<sub>4</sub></td>
        <td class="angka">${[bo.lambda1, bo.lambda2, bo.lambda3, bo.lambda4]
          .map((v) => (v === undefined ? "-" : v.toFixed(2))).join(" / ")}</td></tr>
      <tr><td>Nilai objektif Z</td><td class="angka">${h.Z.toFixed(6)}</td></tr>
      <tr><td>Nilai fitness F</td><td class="angka">${h.F.toFixed(6)}</td></tr>
      ${h.iterasi ? `<tr><td>Iterasi terpakai</td>
        <td class="angka">${h.iterasi}</td></tr>` : ""}
      ${h.seed !== null && h.seed !== undefined
        ? `<tr><td>Seed</td><td class="angka">${h.seed}</td></tr>` : ""}
      <tr><td>Waktu komputasi</td><td class="angka">${h.runtime.toFixed(2)} detik</td></tr>
      <tr><td>Validasi struktur solusi</td>
        <td class="angka">${h.validasi_ok ? "lolos" : "gagal"}</td></tr>
    </table>
    ${(h.validasi_pesan || []).length
      ? `<p class="bantu">${h.validasi_pesan.map(aman).join("<br>")}</p>` : ""}`;
}

function panelJalan() {
  // Seed selalu ditampilkan. Tanpa itu rencana yang disukai tidak dapat
  // dipanggil ulang, sebab seed bawaannya diundi dari jam.
  const b = bungkusHasil || {};
  if (b.seed === undefined || b.seed === null) return "";
  return `<div class="panel-jalan">
    <span>Seed <strong>${b.seed}</strong>
      <small>${aman(b.asal_seed || "")}</small></span>
    <span>Waktu luang per destinasi <strong>${b.beban_perhentian} menit</strong>
      <small>${b.kbbm} km/liter</small></span>
    <button type="button" id="salin-seed" class="tombol-garis">Pakai seed ini lagi</button>
  </div>`;
}

function gambarJadwal(h) {
  const pesan = [...(h.pesan || []), ...(bungkusHasil.catatan || [])];
  let html = panelJalan();
  html += pesan.length
    ? `<div class="peringatan"><strong>Catatan</strong><ul>${
        pesan.map((p) => `<li>${aman(p)}</li>`).join("")}</ul></div>`
    : "";

  html += h.hari.map((hari) => {
    if (!hari.perhentian.length) {
      return `<div class="hari-judul"><h2>Hari ${hari.hari}</h2>
        <span class="hari-cip">${tanggalIndo(hari.tanggal)}</span></div>
        <p class="bantu">Tidak ada kunjungan pada hari ini.</p>`;
    }
    const pakai = hari.selesai !== null ? hari.selesai - hari.mulai : 0;
    let isi = `<div class="hari-judul">
        <h2>Hari ${hari.hari}</h2>
        <span class="hari-cip">${tanggalIndo(hari.tanggal)}</span>
        <span class="hari-tandai">${Math.round(pakai)} dari ${hari.kuota} menit
          &middot; ${hari.jarak_km} km</span>
      </div><div class="linimasa">`;

    hari.perhentian.forEach((t, i) => {
      isi += t.peran === "akomodasi" ? kartuHotel(t, hari) : kartuDestinasi(t);
      if (t.ruas && i < hari.perhentian.length - 1) {
        isi += `<div class="ruas ${t.ruas.antarkota ? "antarkota" : ""}"><span>${
          t.ruas.antarkota
            ? `&#128652; Perpindahan antarkota: ${aman(t.ruas.dari_kota)} &rarr; ${aman(t.ruas.ke_kota)} (${Math.round(t.ruas.menit)} mnt, ${t.ruas.km} km)`
            : `&#128663; ${Math.round(t.ruas.menit)} mnt &middot; ${t.ruas.km} km`
        }</span></div>`;
        isi += panelJeda(t, hari.perhentian[i + 1]);
      }
    });
    return isi + "</div>";
  }).join("");

  html += panelSusunUlang();
  html += panelTidakDipilih(h);
  el("isi-jadwal").innerHTML = html;
  pasangKendali();
}

// Selisih antara saat rombongan tiba dan saat kunjungan boleh dimulai. Dua
// sebabnya: menunggu jendela istirahat makan berakhir, atau menunggu jam buka
// destinasi. Keduanya memakai kuota hari, jadi ditampilkan apa adanya supaya
// lompatan jam pada linimasa tidak terbaca sebagai kekeliruan.
function panelJeda(t, berikut) {
  if (!berikut || berikut.peran !== "destinasi") return "";
  const berangkat = t.pergi;
  if (berangkat == null || berikut.tiba == null) return "";
  const seharusnya = berangkat + (t.ruas ? t.ruas.menit : 0);
  const jeda = berikut.tiba - seharusnya;
  if (jeda < 1) return "";
  const w = (keterangan.istirahat || []).find(
    (r) => seharusnya < r.selesai && berikut.tiba > r.mulai);
  const nama = w
    ? (w.mulai < 15 * 60 ? "Istirahat makan siang" : "Istirahat makan malam")
    : "Menunggu jam buka";
  return `<div class="ruas jeda"><span>&#9203; ${nama} &middot; ${
    jam(seharusnya)} &ndash; ${jam(berikut.tiba)} &middot; ${
    Math.round(jeda)} mnt</span></div>`;
}

function kartuHotel(t, hari) {
  const awal = t.ujung === "awal";
  return `<div class="kartu-henti hotel">
    <span class="simpul">&#127976;</span>
    <div class="henti-kiri">
      <span class="henti-cip">${awal ? "Titik awal" : `Titik akhir hari ${hari.hari}`}</span>
      <span class="henti-cip">${jam(awal ? t.pergi : t.tiba)}</span>
      <h3 class="henti-nama">${aman(t.nama)}</h3>
      <div class="henti-tandai">
        <span class="tandai">${aman(t.kota)}</span>
        ${t.harga_malam ? `<span class="tandai">${rupiah(t.harga_malam)} / malam</span>` : ""}
      </div>
      <p class="henti-catat">${awal
        ? "Berangkat dari akomodasi ini."
        : "Menginap untuk melanjutkan perjalanan esok hari."}</p>
    </div></div>`;
}

function kartuDestinasi(t) {
  const terkunci = dikunci.has(t.id), tertolak = ditolak.has(t.id);
  return `<div class="kartu-henti destinasi">
    <div class="henti-kiri">
      <span class="henti-cip">${aman(t.kategori)}</span>
      <h3 class="henti-nama">${aman(t.nama)}</h3>
      <div class="henti-tandai">
        ${t.sifat ? `<span class="tandai">${aman(t.sifat)}</span>` : ""}
        <span class="tandai">&#9201; ${durasiTeks(t.durasi_kunjungan ?? t.durasi)} kunjungan</span>
        <span class="tandai">skor ${t.skor.toFixed(2)}</span>
      </div>
    </div>
    <div class="henti-kanan">
      <div class="kotak-jam">
        <div><span class="kecil">Tiba</span><span class="jam-nilai">${jam(t.tiba)}</span></div>
        ${t.beban ? `<div><span class="kecil">Waktu luang</span>
          <span class="jam-nilai">${Math.round(t.beban)} mnt</span></div>` : ""}
        <div><span class="kecil">Mulai</span><span class="jam-nilai">${jam(t.mulai_kunjungan ?? t.tiba)}</span></div>
        <div><span class="kecil">Selesai</span><span class="jam-nilai">${jam(t.pergi)}</span></div>
        <div class="pisah"></div>
        <div><span class="kecil">Tiket</span>
          <span class="jam-nilai">${t.tiket ? rupiah(t.tiket) : "Gratis"}</span></div>
      </div>
      <div class="kendali">
        <button type="button" data-kunci="${t.id}" class="${terkunci ? "nyala" : ""}">
          ${terkunci ? "&#128274; Dikunci" : "Kunci"}</button>
        <button type="button" data-tolak="${t.id}" class="tolak ${tertolak ? "nyala" : ""}">
          ${tertolak ? "Ditolak" : "Tolak"}</button>
      </div>
    </div></div>`;
}

function panelSusunUlang() {
  if (!dikunci.size && !ditolak.size) {
    return `<p class="bantu" style="margin-top:20px">
      Tekan <strong>Kunci</strong> pada destinasi yang wajib muncul, atau
      <strong>Tolak</strong> pada destinasi yang tidak diinginkan, lalu susun ulang.
      Keduanya diterapkan lewat Persamaan (2.18a) dan (2.18b).</p>`;
  }
  // Daftar kendali aktif ditampilkan tersendiri, bukan hanya sebagai tombol
  // pada kartu destinasi. Destinasi yang ditolak hilang dari jadwal sehingga
  // kartunya ikut hilang, dan tanpa daftar ini penolakannya hanya dapat
  // dibatalkan dengan menghapus seluruh kendali sekaligus.
  const nama = (id) => {
    const d = (keterangan && keterangan.destinasi || []).find((x) => x.id === id);
    return d ? d.nama : id;
  };
  const cip = (id, jenis) => `<span class="cip-kendali ${jenis}">
      ${aman(nama(id))}
      <button type="button" data-lepas="${aman(id)}" data-jenis="${jenis}"
              title="Lepaskan">&times;</button></span>`;

  return `<div class="susun-ulang">
    <p>${dikunci.size} destinasi dikunci, ${ditolak.size} ditolak.
      Perubahan belum diterapkan sampai itinerary disusun ulang.</p>
    <div class="kendali-aktif">
      ${[...dikunci].map((id) => cip(id, "kunci")).join("")}
      ${[...ditolak].map((id) => cip(id, "tolak")).join("")}
    </div>
    <button type="button" class="tombol-garis" id="bersihkan-kendali">Bersihkan semua</button>
    <button type="button" class="tombol-hitam" id="susun-ulang">Susun Ulang</button>
  </div>`;
}

function panelTidakDipilih(h) {
  const d = h.tidak_dipilih || [];
  if (!d.length) return "";
  const tampil = d.slice(0, 25);
  return `<details class="kartu-blok" style="margin-top:22px">
    <summary style="cursor:pointer;font-weight:700">
      Destinasi tidak dipilih (${d.length})</summary>
    <p class="bantu">Kandidat yang tersedia tetapi tidak masuk itinerary, beserta
      alasan yang dapat diperiksa dari batasan model.</p>
    <div class="tolak-daftar">${tampil.map((r) => `
      <div class="tolak-baris">
        <div><strong>${aman(r.nama)}</strong>
          <div class="alasan">${aman(r.kategori)} &middot; ${aman(r.kota)} &middot;
            skor ${r.skor} &middot; ${r.tiket ? rupiah(r.tiket) : "gratis"}</div>
          <div class="alasan">${aman(r.alasan)}</div></div>
        <div class="kanan">
          ${ditolak.has(r.id)
            ? `<button type="button" class="tombol-garis" data-batal-tolak="${r.id}">
                 Batalkan tolak</button>`
            : ""}
          <button type="button" class="tombol-garis" data-kunci="${r.id}">
            ${dikunci.has(r.id) ? "Dikunci" : "Kunci"}</button>
        </div>
      </div>`).join("")}</div>
    ${d.length > tampil.length
      ? `<p class="bantu">Menampilkan ${tampil.length} dari ${d.length}.</p>` : ""}
  </details>`;
}

function pasangKendali() {
  el("isi-jadwal").querySelectorAll("[data-kunci]").forEach((b) =>
    b.addEventListener("click", () => {
      const id = b.dataset.kunci;
      if (dikunci.has(id)) dikunci.delete(id);
      else { dikunci.add(id); ditolak.delete(id); }
      gambarJadwal(bungkusHasil.hasil[kunciAktif]);
    }));
  el("isi-jadwal").querySelectorAll("[data-tolak]").forEach((b) =>
    b.addEventListener("click", () => {
      const id = b.dataset.tolak;
      if (ditolak.has(id)) ditolak.delete(id);
      else { ditolak.add(id); dikunci.delete(id); }
      gambarJadwal(bungkusHasil.hasil[kunciAktif]);
    }));
  // Melepas satu kendali, tanpa menghapus yang lain.
  el("isi-jadwal").querySelectorAll("[data-lepas]").forEach((b) =>
    b.addEventListener("click", () => {
      const id = b.dataset.lepas;
      if (b.dataset.jenis === "kunci") dikunci.delete(id);
      else ditolak.delete(id);
      gambarJadwal(bungkusHasil.hasil[kunciAktif]);
    }));
  // Membatalkan penolakan dari daftar destinasi yang tidak dipilih.
  el("isi-jadwal").querySelectorAll("[data-batal-tolak]").forEach((b) =>
    b.addEventListener("click", () => {
      ditolak.delete(b.dataset.batalTolak);
      gambarJadwal(bungkusHasil.hasil[kunciAktif]);
    }));
  const sl = el("salin-seed");
  // Seed diisikan ke kotak seed lalu pengguna dibawa ke formulir. Kotak itu
  // berada di dalam Pilihan lanjutan yang tertutup, jadi bagiannya dibuka
  // dan digulir ke sana supaya terlihat bahwa seed sudah terisi. Parameter
  // lain pada formulir tidak berubah, sehingga menekan Buat Itinerary lagi
  // menghasilkan rencana yang sama persis.
  if (sl) sl.addEventListener("click", () => {
    const kotak = el("seed");
    kotak.value = bungkusHasil.seed;
    const lanjutan = kotak.closest("details");
    if (lanjutan) lanjutan.open = true;
    pindah("rencana");
    perbaruiRingkasan();
    kotak.scrollIntoView({ behavior: "smooth", block: "center" });
    kotak.focus({ preventScroll: true });
  });
  const s = el("susun-ulang");
  if (s) s.addEventListener("click", () => kirim());
  const c = el("bersihkan-kendali");
  if (c) c.addEventListener("click", () => {
    dikunci.clear(); ditolak.clear();
    gambarJadwal(bungkusHasil.hasil[kunciAktif]);
  });
}

// Geometri jalan per bungkus hasil, supaya berpindah tab tidak menarik ulang.
const simpananGeometri = new Map();

async function ambilGeometri(h) {
  const kunci = h.hari.map((d) =>
    d.perhentian.map((t) => `${t.lon.toFixed(5)},${t.lat.toFixed(5)}`).join(";")
  ).join("|");
  if (simpananGeometri.has(kunci)) return simpananGeometri.get(kunci);
  try {
    const r = await fetch("/api/geometri", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hari: h.hari.map((d) => d.perhentian.map((t) => [t.lon, t.lat])),
      }),
    });
    const j = await r.json();
    const g = j.hari || null;
    simpananGeometri.set(kunci, g);
    return g;
  } catch (_) {
    simpananGeometri.set(kunci, null);
    return null;
  }
}

async function gambarPeta(h) {
  if (typeof L === "undefined") {
    el("peta").innerHTML =
      '<p class="bantu" style="padding:20px">Peta tidak dapat dimuat.</p>';
    return;
  }
  if (peta === null) {
    peta = L.map("peta", { scrollWheelZoom: false });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap", maxZoom: 18,
    }).addTo(peta);
  }
  if (lapisan) peta.removeLayer(lapisan);
  lapisan = L.layerGroup().addTo(peta);

  // Geometri jalan sebenarnya. Hari yang gagal diambil digambar sebagai garis
  // lurus antar perhentian, supaya peta tetap terbaca.
  const geometri = await ambilGeometri(h);

  const semua = [];
  h.hari.forEach((hari, i) => {
    const warna = WARNA[i % WARNA.length];
    const titik = hari.perhentian.map((t) => [t.lat, t.lon]);
    if (titik.length < 2) return;
    semua.push(...titik);
    const jalan = geometri && geometri[i];
    L.polyline(jalan || titik, {
      color: warna, weight: jalan ? 4 : 3, opacity: .8,
      dashArray: jalan ? null : "6 6",
    }).addTo(lapisan);

    let urut = 0;
    hari.perhentian.forEach((t) => {
      const hotel = t.peran === "akomodasi";
      if (!hotel) urut += 1;
      const tanda = hotel
        ? L.divIcon({ className: "", iconSize: [22, 22],
            html: `<div style="width:22px;height:22px;border-radius:50%;
              background:#2b3b44;color:#fff;display:grid;place-items:center;
              font:700 11px/1 sans-serif;border:2px solid #fff;
              box-shadow:0 1px 4px rgba(0,0,0,.3)">&#9733;</div>` })
        : L.divIcon({ className: "", iconSize: [22, 22],
            html: `<div style="width:22px;height:22px;border-radius:50%;
              background:${warna};color:#fff;display:grid;place-items:center;
              font:700 11px/1 sans-serif;border:2px solid #fff;
              box-shadow:0 1px 4px rgba(0,0,0,.3)">${urut}</div>` });
      L.marker([t.lat, t.lon], { icon: tanda }).bindPopup(
        `<strong>${aman(t.nama)}</strong><br>Hari ${hari.hari}` +
        (hotel ? " &middot; akomodasi"
               : `<br>${aman(t.kategori)}${t.sifat ? " &middot; " + aman(t.sifat) : ""}` +
                 `<br>${jam(t.tiba)} &ndash; ${jam(t.pergi)} (${durasiTeks(t.durasi)})` +
                 `<br>${t.tiket ? rupiah(t.tiket) : "gratis"}`)
      ).addTo(lapisan);
    });
  });

  el("peta-ket").innerHTML = h.hari.map((hari, i) =>
    `<span class="tandai" style="border-left:3px solid ${WARNA[i % WARNA.length]}">
      Hari ${hari.hari}</span>`).join(" ") +
    " &nbsp; Bintang menandai akomodasi, angka menandai urutan kunjungan.";

  if (semua.length) peta.fitBounds(L.latLngBounds(semua).pad(.12));
  else peta.setView([-7.2, 110.6], 9);
  setTimeout(() => peta.invalidateSize(), 60);
}

// ------------------------------------------------------------ pemasangan
el("tab").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  [...el("tab").children].forEach((x) => x.classList.toggle("aktif", x === b));
  const nama = b.dataset.tab;
  for (const n of ["jadwal", "peta", "biaya"]) {
    el("isi-" + n).classList.toggle("sembunyi", n !== nama);
  }
  if (nama === "peta" && bungkusHasil) gambarPeta(bungkusHasil.hasil[kunciAktif]);
});

el("formulir").addEventListener("submit", kirim);

muatKeterangan().catch((g) =>
  tampilkanGalat("Gagal memuat keterangan dataset.", String(g))
);

// ------------------------------------------------------------ tambah destinasi
// Destinasi tambahan hanya hidup di memori browser dan dikirim ulang pada tiap
// permintaan. Tidak ada yang disimpan di peladen maupun di berkas dataset, jadi
// memuat ulang halaman mengembalikannya ke 90 destinasi apa adanya.
let destinasiTambahan = [];

function gambarDestinasiTambahan() {
  const wadah = el("td-daftar");
  if (!wadah) return;
  wadah.innerHTML = destinasiTambahan.map((d, i) => `
    <span class="cip-kendali">${aman(d.nama)}
      <button type="button" data-hapus-td="${i}" title="Hapus">&times;</button></span>`).join("");
  wadah.querySelectorAll("[data-hapus-td]").forEach((b) =>
    b.addEventListener("click", () => {
      destinasiTambahan.splice(parseInt(b.dataset.hapusTd, 10), 1);
      gambarDestinasiTambahan();
    }));
}

function siapkanTambahDestinasi() {
  const kota = el("td-kota");
  const kategori = el("td-kategori");
  if (!kota || !keterangan) return;
  kota.innerHTML = keterangan.kota
    .map((k) => `<option value="${aman(k)}">${aman(k)}</option>`).join("");
  kategori.innerHTML = keterangan.kategori
    .map((k) => `<option value="${aman(k)}">${aman(k)}</option>`).join("");

  el("td-tambah").addEventListener("click", () => {
    const nama = el("td-nama").value.trim();
    const lat = parseFloat(el("td-lat").value);
    const lon = parseFloat(el("td-lon").value);
    if (!nama) return tampilkanGalat("Nama destinasi tambahan belum diisi.");
    if (!Number.isFinite(lat) || !Number.isFinite(lon))
      return tampilkanGalat("Lintang dan bujur destinasi tambahan belum diisi.");
    destinasiTambahan.push({
      nama,
      kota: el("td-kota").value,
      kategori: el("td-kategori").value,
      sifat: el("td-sifat").value,
      lat, lon,
      tiket: parseFloat(el("td-tiket").value) || 0,
      durasi: parseFloat(el("td-durasi").value) || 60,
      skor: parseFloat(el("td-skor").value) || 0,
      jam_buka_teks: el("td-jam").value.trim(),
    });
    ["td-nama", "td-lat", "td-lon", "td-jam"].forEach((x) => { el(x).value = ""; });
    gambarDestinasiTambahan();
  });
}
