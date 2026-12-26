/* Denizaltı ve sonar haberleri toplayıcı — SUNUCU tarafı.

   Neden sunucuda: haber beslemeleri CORS başlığı vermiyor, tarayıcıdan doğrudan
   okunamıyor. Ayrıca uygulama çevrimdışı çalışıyor; telefonun on beş siteye tek
   tek gitmesi değil, tek bir küçük dosya indirmesi gerekiyor. Bu betik beslemeleri
   okur, süzer ve tek bir haber.json yazar; uygulama o dosyayı indirir.

   Çalıştırma (GitHub Actions ya da elle):
     node haber_topla.mjs cikti/haber.json [onceki.json]

   Node 22+ gerekiyor (global fetch). Dış paket kullanmıyor.

   Okuma özeti: her haberin sayfası çekilip Türkçe bir okuma özeti yazılıyor
   (haber_metin.mjs + haber_ozet.mjs), böylece uygulamada habere dokununca
   çevrimdışı okunacak bir metin oluyor. Makalenin kendisi DOSYAYA YAZILMIYOR;
   yalnız özet ve özgün bağlantı duruyor.

   Çeviri: yabancı başlık ve özet Türkçeye çevriliyor (haber_ceviri.mjs).
   Düz makine çevirisi askeri terimlerde ("conning tower", "towed array",
   "bow sonar") güvenilmez, o yüzden çeviri bir terim sözlüğüyle birlikte dil
   modeline veriliyor ve her kayıt tek tek denetleniyor. Kaynağın dil etiketi
   kayda yazılmaya devam ediyor; uygulama onu rozet olarak gösteriyor.
   Anahtar yoksa çeviri atlanır, haberler İngilizce kalır. */

import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { cevir } from "./haber_ceviri.mjs";
import { ozetle } from "./haber_ozet.mjs";

/* Kaynaklar. Ölçüldü (2026-12-09, tek çekimde kayıt / "denizaltı|sonar" isabeti):
     Naval News        10 / 42      USNI News        30 / 59
     Defense News      10 / 70      Naval Technology 10 /  4
     Maritime Exec.   Atom biçimi   denizhaber.net   28 / (yerli, denizcilik)
     SavunmaSanayiST   10 /  3      DefenceTurk      10 /  2
   Yerli kaynaklar seyrek isabet veriyor; dosyanın 60 gün biriktirmesinin sebebi
   bu. Tek çekimde iki haber gelen bir kaynak, iki ayda otuz haber getirir. */
export const KAYNAKLAR = [
  { ad: "Naval News",        u: "https://www.navalnews.com/feed/",              d: "en" },
  { ad: "USNI News",         u: "https://news.usni.org/feed",                   d: "en" },
  { ad: "Defense News",      u: "https://www.defensenews.com/arc/outboundfeeds/rss/category/naval/?outputType=xml", d: "en" },
  { ad: "Naval Technology",  u: "https://www.naval-technology.com/feed/",       d: "en" },
  { ad: "Maritime Executive", u: "https://maritime-executive.com/articles.rss", d: "en" },
  { ad: "Deniz Haber",       u: "https://www.denizhaber.net/rss",               d: "tr" },
  { ad: "SavunmaSanayiST",   u: "https://www.savunmasanayist.com/feed/",        d: "tr" },
  { ad: "DefenceTurk",       u: "https://www.defenceturk.net/feed",             d: "tr" }
];

export const OMUR_GUN = 60;      /* kayıt kaç gün taşınır */
export const EN_COK = 200;       /* dosya şişmesin */
export const OZET_HARF = 200;    /* özet kaç harfe kırpılır */
const ZAMAN_ASIMI = 25000;       /* bir besleme için ms */

/* Süzgeç. Aranan şey denizaltı ve sualtı akustiği; "submarine cable" bilerek
   içeride, çünkü uygulamanın kendi kablo katmanı var. Kelime sınırı şart:
   "sonar" aranırken "personard" gibi şeyler girmesin. */
export const ANAHTAR = [
  /denizalt[ıi]/i, /sualt[ıi]/i, /su alt[ıi]/i, /\bsonar/i, /sonobo?y/i,
  /hidrofon/i, /akustik/i, /torpido/i, /\bsida\b/i, /insans[ıi]z sualt[ıi]/i,
  /submarine/i, /\bsub-?surface\b/i, /undersea/i, /underwater/i,
  /sonobuoy/i, /hydrophone/i, /towed array/i, /\bASW\b/, /anti-submarine/i,
  /torpedo/i, /\bUUV\b/, /\bAUV\b/, /seabed/i, /bathymetr/i, /\bSSN\b/, /\bSSK\b/, /\bSSBN\b/
];
/* Bunlardan biri geçiyorsa elenir: "submarine volcano", "submarine canyon" gibi
   jeoloji haberleri aranan şey değil; "sonar" kelimesi de şirket adlarında geçiyor. */
export const ELEME = [/submarine volcano/i, /submarine canyon/i, /submarine landslide/i];

/* ---------- saf kısım: ağ yok, sınamalar bunu çağırır ---------- */

const VARLIK = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };
/* Besleme gövdesi HTML taşıyor: etiketler ve varlıklar temizlenmeden özet olmaz. */
export function temizMetin(s) {
  return String(s == null ? "" : s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z#0-9]+);/gi, (t, a) => (a.toLowerCase() in VARLIK ? VARLIK[a.toLowerCase()] : t))
    .replace(/\s+/g, " ")
    .trim();
}
/* Özet: cümle ortasında kesmek yerine son boşluktan kırp. */
export function kirp(s, n) {
  const t = temizMetin(s);
  if (t.length <= n) return t;
  const kesik = t.slice(0, n);
  const bosluk = kesik.lastIndexOf(" ");
  return (bosluk > n * 0.6 ? kesik.slice(0, bosluk) : kesik).replace(/[\s.,;:]+$/, "") + "…";
}
const etiket = (parca, ad) => {
  const m = parca.match(new RegExp(`<${ad}(?:\\s[^>]*)?>([\\s\\S]*?)</${ad}>`, "i"));
  return m ? m[1] : "";
};
/* Atom'da bağlantı bir özniteliktir: <link rel="alternate" href="..."/> */
const atomBag = (parca) => {
  const hepsi = [...parca.matchAll(/<link\b([^>]*)>/gi)].map(m => m[1]);
  const uygun = hepsi.find(a => /rel\s*=\s*["']?alternate/i.test(a)) || hepsi[0] || "";
  const m = uygun.match(/href\s*=\s*["']([^"']+)["']/i);
  return m ? m[1] : "";
};

/* Bir beslemenin gövdesini kayıtlara çevirir. RSS <item> ve Atom <entry>
   birlikte destekleniyor: Maritime Executive Atom veriyor, ötekiler RSS. */
export function beslemeAyikla(xml, kaynak) {
  const metin = String(xml || "");
  const atom = /<entry[\s>]/i.test(metin) && !/<item[\s>]/i.test(metin);
  const parcalar = [...metin.matchAll(atom ? /<entry[\s>][\s\S]*?<\/entry>/gi
                                           : /<item[\s>][\s\S]*?<\/item>/gi)].map(m => m[0]);
  const kayit = [];
  for (const p of parcalar) {
    const b = temizMetin(etiket(p, "title"));
    const u = temizMetin(atom ? atomBag(p) : etiket(p, "link")) ||
              temizMetin(etiket(p, "guid"));
    if (!b || !/^https?:\/\//i.test(u)) continue;
    const tarih = etiket(p, "pubDate") || etiket(p, "published") ||
                  etiket(p, "updated") || etiket(p, "dc:date");
    const t = Date.parse(temizMetin(tarih));
    kayit.push({
      b,
      o: kirp(etiket(p, "description") || etiket(p, "summary") || etiket(p, "content"), OZET_HARF),
      k: kaynak && kaynak.ad ? kaynak.ad : "",
      d: kaynak && kaynak.d ? kaynak.d : "",
      u,
      t: isFinite(t) ? new Date(t).toISOString() : null
    });
  }
  return kayit;
}

/* Haber bizi ilgilendiriyor mu: başlıkta ya da özette anahtar geçsin. */
export function ilgiliMi(k) {
  const metin = `${(k && k.b) || ""} ${(k && k.o) || ""}`;
  if (ELEME.some(r => r.test(metin))) return false;
  return ANAHTAR.some(r => r.test(metin));
}

/* Aynı haberin eski kaydından TAŞINMASI gereken alanlar.

   Neden gerekiyor: besleme aynı haberi günlerce veriyor, ve birleştirmede
   "yeni kazanıyor". Bu taşıma olmasa dün Türkçeye çevrilmiş bir haber bugün
   beslemeden İngilizce hâliyle gelip çeviriyi silerdi; haber her gün yeniden
   çevrilir, okuma özeti de her gün yeniden yazılırdı. İkisi de kota yer. */
export function kaynastir(yeni, eski) {
  if (!eski || eski === yeni) return { ...yeni };
  const k = { ...yeni };
  /* c damgalı kayıtta b ve o ZATEN Türkçe; beslemeden gelen İngilizce
     hâlleri onların yerine geçmemeli. */
  if (eski.c) { k.b = eski.b; k.o = eski.o; k.c = 1; }
  if (eski.m) k.m = eski.m;
  else if (+eski.mx) k.mx = +eski.mx;
  return k;
}

/* Eski dosyayla yeni çekimi birleştirir: adrese göre tekleştirir, ömrü dolanı
   atar, yeniden eskiye sıralar, EN_COK ile kırpar. Saat verilmeyen kayıt
   atılmıyor — çekildiği an yazılıyor, yoksa tarihsiz beslemeler hiç girmezdi. */
export function birlestir(eski, yeni, simdi) {
  const an = simdi == null ? Date.now() : +simdi;
  const sinir = an - OMUR_GUN * 86400000;
  const gorulen = new Map();
  const anahtarla = (k) => String(k.u || "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
  /* Eskiyi adrese göre dizine alıyoruz: yeni kayıt gelince çeviri ve özet
     alanları oradan taşınacak. */
  const eskiDizin = new Map();
  for (const k of (eski || [])) {
    if (!k || !k.u) continue;
    const a = anahtarla(k);
    if (a && !eskiDizin.has(a)) eskiDizin.set(a, k);
  }
  for (const k of [...(yeni || []), ...(eski || [])]) {   /* yeni önce: taze alan kazansın */
    if (!k || !k.b || !k.u) continue;
    const a = anahtarla(k);
    if (!a || gorulen.has(a)) continue;
    const t = k.t ? Date.parse(k.t) : NaN;
    const zaman = isFinite(t) ? t : an;
    if (zaman < sinir) continue;
    if (zaman > an + 86400000) continue;                  /* geleceğe tarihli kayıt: bozuk */
    gorulen.set(a, { ...kaynastir(k, eskiDizin.get(a)), t: new Date(zaman).toISOString() });
  }
  return [...gorulen.values()].sort((x, y) => Date.parse(y.t) - Date.parse(x.t)).slice(0, EN_COK);
}

/* Dosya gövdesi. Uygulama bunu okuyor; biçim denetimi orada da var. */
export function dosyaYap(haberler, an) {
  const sayac = {};
  for (const h of haberler) sayac[h.k] = (sayac[h.k] || 0) + 1;
  return {
    surum: 1,
    alindi: new Date(an == null ? Date.now() : +an).toISOString(),
    omurGun: OMUR_GUN,
    sayi: haberler.length,
    kaynaklar: Object.entries(sayac).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n),
    haberler
  };
}

/* ---------- ağ ---------- */

async function cek(u) {
  const kes = AbortSignal.timeout ? AbortSignal.timeout(ZAMAN_ASIMI) : undefined;
  const y = await fetch(u, {
    signal: kes,
    redirect: "follow",
    headers: { "user-agent": "DenizNoktasi-haber/1.0", accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8" }
  });
  if (!y.ok) throw new Error("HTTP " + y.status);
  return await y.text();
}

export async function topla(kaynaklar) {
  const hepsi = [], rapor = [];
  for (const k of (kaynaklar || KAYNAKLAR)) {
    try {
      const xml = await cek(k.u);
      const kayit = beslemeAyikla(xml, k);
      const ilgili = kayit.filter(ilgiliMi);
      hepsi.push(...ilgili);
      rapor.push(`${k.ad}: ${kayit.length} kayıt, ${ilgili.length} ilgili`);
    } catch (e) {
      /* Bir kaynağın düşmesi toplamayı düşürmez: ötekiler yine gelir. */
      rapor.push(`${k.ad}: DÜŞTÜ (${e && e.message ? e.message : e})`);
    }
  }
  return { haberler: hepsi, rapor };
}

/* ---------- komut satırı ---------- */

const buDosya = import.meta.url.endsWith("haber_topla.mjs");
if (buDosya && process.argv[1] && process.argv[1].includes("haber_topla")) {
  const cikti = process.argv[2] || "cikti/haber.json";
  const oncekiYol = process.argv[3];
  let eski = [];
  if (oncekiYol) {
    try {
      const o = JSON.parse(readFileSync(oncekiYol, "utf8"));
      if (Array.isArray(o.haberler)) eski = o.haberler;
      console.log(`önceki dosya: ${eski.length} kayıt`);
    } catch (e) { console.log("önceki dosya okunamadı, sıfırdan"); }
  }
  const { haberler, rapor } = await topla();
  for (const r of rapor) console.log("  " + r);
  const birlesik = birlestir(eski, haberler, Date.now());
  if (!birlesik.length) { console.error("hiç kayıt toplanamadı"); process.exit(1); }
  /* Çeviri: yalnız damgasız yabancı kayıtlar. Önceki dosyadan taşınan
     çevrilmemişler de buraya düşer, yani eski birikim kendiliğinden dolar.
     Düşerse toplama düşmüyor — kayıt İngilizce kalır, yarın yine denenir. */
  const ceviri = await cevir(birlesik, { kirp });
  console.log("çeviri: " + ceviri.not);
  /* Okuma özeti: sayfalar çekilip Türkçe özet yazılıyor. Çeviriden SONRA,
     çünkü özet başlığı da görüyor ve başlığın Türkçesi daha iyi.
     Düşerse toplama düşmüyor — haber özetsiz kalır, yarın yine denenir. */
  const ozet = await ozetle(ceviri.kayitlar, {});
  console.log("özet: " + ozet.not);
  const yazilacak = ozet.kayitlar;
  const cevrilen = yazilacak.filter(k => k && k.c).length;
  const ozetli = yazilacak.filter(k => k && k.m).length;
  mkdirSync(dirname(cikti), { recursive: true });
  writeFileSync(cikti, JSON.stringify(dosyaYap(yazilacak, Date.now())), "utf8");
  console.log(`yazıldı: ${cikti} · ${yazilacak.length} haber (${haberler.length} bu turda ilgili, ${cevrilen} çevrilmiş, ${ozetli} özetli)`);
}
