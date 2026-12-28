/* GEÇİCİ, tek ölçüm: Open Waters'ın bölge bölge gemi sayısı. Hiçbir yere yazmaz,
   günlüğe yalnız SAYI basar; gemi kaydı basmaz. Hesap ve anahtar yok. */
const UA = "ais-kapsama-olcumu/1.0 (https://github.com/sahmattr/deniz-noktas-ais)";
const T = "https://ais.openwaters.io/v1/";
const BOLGE = [   /* ilk uyan kazanır: ad, güney, batı, kuzey, doğu */
  ["Çanakkale Boğazı", 39.95, 26.05, 40.5, 26.75],
  ["İstanbul Boğazı", 40.98, 28.92, 41.25, 29.2],
  ["Marmara (Boğaz hariç)", 40.28, 26.75, 41.12, 30.0],
  ["Karadeniz Türkiye kıyısı", 40.9, 27.9, 42.3, 41.7],
  ["Ege", 35.0, 23.0, 41.0, 28.3],
  ["Türkiye Akdeniz kıyısı", 35.8, 28.3, 37.1, 36.4],
  ["haritanın kalanı", 31.0, 23.0, 43.6, 42.0]];
const bolge = (la, lo) => (BOLGE.find(b => la >= b[1] && lo >= b[2] && la <= b[3] && lo <= b[4]) || [null])[0];
const orta = d => { const s = d.slice().sort((a, b) => a - b); return s.length ? +s[s.length >> 1].toFixed(1) : null; };
const al = async yol => { for (let i = 0; ; i++) {
  const y = await fetch(T + yol, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(40000) });
  if (y.ok) return y.json();
  if (y.status === 429 && i < 1) { await new Promise(c => setTimeout(c, 1000 * Math.min(65, +y.headers.get("retry-after") || 60))); continue; }
  throw new Error(`HTTP ${y.status} ${(await y.text()).slice(0, 200)}`); } };
const tablo = {}; for (const b of BOLGE) tablo[b[0]] = { pelyr: new Set(), pelyr30: new Set(), pyas: [], ow: {}, yas: [], kyas: [], kalan: new Set() };

/* Bizim dosya (Pelyr): kendi yazıldığı ana göre 30 dk'dan yeni olanlar ayrıca sayılıyor. */
const o = await (await fetch("https://raw.githubusercontent.com/sahmattr/deniz-noktas-ais/ais-veri/ais.json")).json();
for (const g of o.gemiler) { const b = tablo[bolge(g.la, g.lo)]; if (!b) continue;
  b.pelyr.add(g.m); if (o.t - g.t <= 18e5) { b.pelyr30.add(g.m); b.pyas.push((o.t - g.t) / 6e4); } }
console.log("bizim dosya", new Date(o.t).toISOString(), "kaynak", o.kaynak, "toplam", o.gemiler.length);

/* Hesapsız sınır 100 derece kare: harita boylamdan üçe bölünüyor. */
const simdi = Date.now(), gor = new Map(), hatalar = [];
for (const [b, d] of [[23, 29.4], [29.4, 35.7], [35.7, 42]]) try {
  const v = await al(`vessels?bbox=31,${b},43.6,${d}&kind=vessel&max_age=30m&max_age_moving=30m`);
  console.log(`dilim ${b}-${d}: ${(v.features || []).length} kayıt${v.truncated ? " KIRPIK" : ""}`);
  for (const f of v.features || []) if (f.properties?.mmsi) gor.set(+f.properties.mmsi, f);
} catch (e) { hatalar.push(`dilim ${b}-${d}: ${e.message}`); }
const tur = s => String(s || "?").split(/[:/]/)[0], biten = new Set(["aishub", "aisstream"]);
for (const [m, f] of gor) { const [lo, la] = f.geometry.coordinates, b = tablo[bolge(la, lo)]; if (!b) continue;
  const s = tur(f.properties.source), y = (simdi - Date.parse(f.properties.position_at)) / 6e4;
  b.ow[s] = (b.ow[s] || 0) + 1; b.yas.push(y); if (!biten.has(s)) { b.kalan.add(m); b.kyas.push(y); } }
const hepsiP = new Set(o.gemiler.map(g => g.m));
for (const [ad, b] of Object.entries(tablo)) console.log(JSON.stringify({ bolge: ad,
  pelyr_6sa: b.pelyr.size, pelyr_30dk: b.pelyr30.size, pelyr_yas_dk: orta(b.pyas), ow_hepsi: b.yas.length, ow_yas_dk: orta(b.yas),
  ow_ocakta: b.kalan.size, ow_ocakta_yas_dk: orta(b.kyas), ocakta_pelyrde_yok: [...b.kalan].filter(m => !hepsiP.has(m)).length, kaynak: b.ow }));

/* Kaç istasyon? Tek istasyona bağlı kapsama kırılgandır. Yalnız bölge ve sayı basılıyor. */
try { const s = await al("stations"), l = Array.isArray(s) ? s : s.stations || s.data || [], say = {};
  for (const i of l) { if (!Array.isArray(i.bbox)) continue; const b = bolge((i.bbox[0] + i.bbox[2]) / 2, (i.bbox[1] + i.bbox[3]) / 2);
    if (b && !biten.has(tur(i.source))) (say[b] ||= []).push([tur(i.source), i.vessels, i.vessels_24h, i.vessels_exclusive_24h, i.uptime_7d]); }
  console.log("istasyon listesi", l.length, "bölgedekiler [tür, 30dk, 24sa, yalnız onun, 7g çalışma]", JSON.stringify(say));
} catch (e) { hatalar.push("istasyonlar: " + e.message); }
if (hatalar.length) { console.log("HATA", hatalar.join(" | ")); process.exitCode = 1; }
