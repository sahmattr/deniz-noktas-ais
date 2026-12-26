/* Haber sayfasının gövde metnini çeker ve okunabilir hâle getirir — SUNUCU tarafı.

   Neden gerek: besleme (RSS/Atom) yalnız başlık ve birkaç cümlelik tanıtım
   veriyor. Uygulamada habere dokunulduğunda ÇEVRİMDIŞI okunacak bir metin
   olması için makalenin kendisinden daha fazla malzeme gerekiyor.

   Neden sunucuda: haber siteleri de CORS başlığı vermiyor, telefon onların
   sayfasını okuyamaz. Ayrıca bu iş günde bir kez yapılıp tek dosyaya
   yazılıyor; uygulama on beş siteye tek tek gitmiyor.

   ÖNEMLİ — burada çıkarılan gövde DOSYAYA YAZILMIYOR. Yalnız özet üretmek
   için dil modeline veriliyor ve atılıyor (haber_ozet.mjs). Açık depoda
   duran şey kaynağın yazısı değil, bizim kendi cümlelerimizle yazdığımız
   Türkçe özet ve kaynağa bağlantı. Bu bilerek böyle: haber.json herkese
   açık bir depoda yayınlanıyor.

   Node 22+ (global fetch). Dış paket kullanmıyor. */

/* Gövde ne kadar büyüse de modele bu kadarı gidiyor. Bir haber makalesi
   genelde 4-8 bin harf; 12 bin, uzun bir dosya haberini de alır. Tavanın
   sebebi hem belirteç maliyeti hem de sayfaya reklam/yorum bulaşmışsa
   modelin konudan sapmaması. */
export const GOVDE_TAVAN = 12000;
/* Bundan kısa bir gövde "makale alınamadı" demektir: çerez duvarı, JS ile
   çizilen sayfa, ya da yalnız başlık dönmüş. Özet istemeye değmez. */
export const GOVDE_TABAN = 400;
/* Sayfa indirmesi için tavanlar. Haber sayfaları 100-400 KB; 2 MB'ı geçen
   şey makale değildir, okumadan bırakılıyor. */
export const INDIRME_TAVAN = 2 * 1024 * 1024;
export const ZAMAN_ASIMI = 20000;

/* ---------- saf kısım: ağ yok, sınamalar bunu çağırır ---------- */

/* Varlık çözücü. haber_topla.mjs'teki temizMetin de benzerini yapıyor ama
   o metni TEK SATIRA indiriyor; burada paragraf araları korunmak zorunda,
   yoksa özete verilen gövde duvar gibi tek blok olur. O yüzden ayrı. */
const VARLIK = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  "#39": "'", ldquo: '"', rdquo: '"', lsquo: "'", rsquo: "'",
  mdash: "—", ndash: "–", hellip: "…", middot: "·", eacute: "é"
};
export function cozVarlik(s) {
  return String(s == null ? "" : s)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z#0-9]+);/gi, (t, a) => (a.toLowerCase() in VARLIK ? VARLIK[a.toLowerCase()] : t));
}

/* Hiç metin taşımayan ya da yalnız sayfa döşemesi olan bloklar. İçerikleriyle
   birlikte atılıyorlar: <script> gövdesi metin sanılırsa özet JSON'la dolar. */
const ATILAN = ["script", "style", "noscript", "svg", "iframe", "template",
                "form", "nav", "header", "footer", "aside", "figure", "figcaption"];

/* Bir kapsayıcının "makale olma" puanı: içindeki <p> metinlerinin toplam
   uzunluğu. Ham HTML uzunluğu YANLIŞ ölçü — menüsü ve betiği şişkin bir blok
   uzun görünür ama metin taşımaz. */
function paragrafPuan(h) {
  return [...String(h).matchAll(/<p[\s>][\s\S]*?<\/p>/gi)]
    .reduce((n, m) => n + m[0].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().length, 0);
}

/* <article>/<main> seçilmesi için gövdedeki paragraf metninin en az bu kadarını
   taşıması gerekiyor. Altında kalıyorsa o kapsayıcı asıl makale değildir. */
export const KAPSAYICI_ORAN = 0.6;

/* Makale gövdesini taşıyan kapsayıcıyı bulur.

   Neden "en uzun <article>" DEĞİL (ölçüldü, 2026-12-26): Naval News'te
   (Elementor/WordPress) asıl makaleyi hiçbir <article> sarmıyor; <article>
   etiketi taşıyan şeyler sayfanın altındaki "ilgili haberler" kartları.
   O ölçüyle sayfadan 71 harf çıkıyordu. Paragraf metni kartı makaleden
   ayırıyor: kart ~2%, asıl makale ~90% taşıyor.

   Ama gövdenin kendisi her zaman en çok paragrafı taşır (makale de onun
   içinde), o yüzden "en yüksek puan" da tek başına ölçü değil. Kural:
   <article>/<main> gövdedeki paragraf metninin KAPSAYICI_ORAN kadarını
   taşıyorsa o seçiliyor — yani makaleyi gerçekten sarıyorsa. Taşımıyorsa
   gövdeye düşülüyor; oraya bulaşan menü artığı satır süzgecinde eleniyor. */
export function kapsayiciSec(html) {
  const metin = String(html || "");
  /* [^>]*> şart: <body[\s>](...) biçimi açılış etiketinin KALANINI da
     yakalıyordu, "class=\"wp-singular post-template-default…\"" diye bir satır
     metnin başına giriyordu (ölçüldü: Naval News, DefenceTurk). */
  const g = metin.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  const govde = g ? g[1] : metin;
  const govdePuan = paragrafPuan(govde);
  let enIyi = null, enIyiPuan = 0;
  for (const ad of ["article", "main"]) {
    for (const m of metin.matchAll(new RegExp(`<${ad}[\\s>][\\s\\S]*?</${ad}>`, "gi"))) {
      const p = paragrafPuan(m[0]);
      if (p > enIyiPuan) { enIyi = m[0]; enIyiPuan = p; }
    }
  }
  if (enIyi && enIyiPuan >= govdePuan * KAPSAYICI_ORAN) return enIyi;
  return govde;
}

/* Paragraf sınırı olan etiketler satır sonuna çevriliyor; gerisi siliniyor. */
const SATIR_SONU = /<\/?(p|br|div|section|h[1-6]|li|ul|ol|tr|blockquote|pre)\b[^>]*>/gi;

/* HTML'den okunabilir düz metin. Satırlar korunuyor: özete verilen gövdede
   paragraf yapısı dursun. */
export function govdeAyikla(html) {
  let m = String(html || "").replace(/<!--[\s\S]*?-->/g, " ");
  for (const ad of ATILAN) {
    m = m.replace(new RegExp(`<${ad}[\\s>][\\s\\S]*?</${ad}>`, "gi"), " ");
    /* Kapanışı olmayan <nav ...> gibi şeyler için: etiketin kendisi de gitsin. */
    m = m.replace(new RegExp(`<\\/?${ad}\\b[^>]*>`, "gi"), " ");
  }
  m = kapsayiciSec(m)
    .replace(SATIR_SONU, "\n")
    .replace(/<[^>]*>/g, " ");
  m = cozVarlik(m);
  const satirlar = m.split("\n")
    .map(s => s.replace(/[ \t\u00a0]+/g, " ").trim())
    /* Düzyazı olmayan satırlar eleniyor. Makale paragrafı ya cümle
       noktalamasıyla biter ya da uzundur; sayfaya bulaşan şeyler (menü,
       "Paylaş", ve asıl derdimiz: sayfanın kenarındaki BAŞKA HABERLERİN
       başlıkları) kısadır ve nokta ile bitmez.

       Ölçüldü (2026-12-26): denizhaber.net'te makaleyi saran <article> yok,
       gövdeye düşülüyor ve 69 satırın çoğu başka haberlerin başlığı oluyordu
       ("Düzgit: Türk sahipli yabancı bayraklı filo ihracat kalemidir", 60
       harf, noktasız). Eşik 40'tan 90'a çıkınca bunlar eleniyor, paragraflar
       kalıyor. Makalenin KENDİ başlığı da eleniyor ama o modele ayrıca
       veriliyor (ozetIstekMetni), kayıp yok. */
    .filter(s => /[.!?…]$/.test(s) || s.length >= 90);
  /* Aynı satır sayfada birkaç kez geçebiliyor (başlık hem üstte hem künyede). */
  const gorulen = new Set(), temiz = [];
  for (const s of satirlar) {
    const a = s.toLowerCase();
    if (gorulen.has(a)) continue;
    gorulen.add(a);
    temiz.push(s);
  }
  return temiz.join("\n").trim().slice(0, GOVDE_TAVAN);
}

/* Gövde özet istemeye değer mi. */
export const govdeYeterli = (g) => String(g || "").length >= GOVDE_TABAN;

/* ---------- ağ ---------- */

/* Tek sayfayı indirir. Dönüş: { govde } ya da { not }.

   Kibarlık: kendini tanıtan bir user-agent veriliyor, yönlendirme izleniyor,
   zaman aşımı var ve çağıran sıralı gidiyor (haber_ozet.mjs). Site
   reddederse ısrar edilmiyor — o haber bağlantısıyla kalır. */
export async function sayfaCek(u, secenek) {
  const s = secenek || {};
  const adres = String(u || "");
  if (!/^https?:\/\//i.test(adres)) return { not: "adres http(s) değil" };
  let y;
  try {
    y = await (s.fetch || fetch)(adres, {
      redirect: "follow",
      signal: AbortSignal.timeout(s.zamanAsimi || ZAMAN_ASIMI),
      headers: {
        /* SADECE ASCII: HTTP başlıkları latin-1 taşıyor, Türkçe harf koyan
           istek daha kurulmadan "Cannot convert argument to a ByteString"
           ile düşüyor. Ölçüldü, uydurma değil. */
        "user-agent": "DenizNoktasi-haber/1.0 (personal offline reader)",
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "accept-language": "tr,en;q=0.8"
      }
    });
  } catch (e) {
    return { not: "indirilemedi: " + ((e && e.message) || e) };
  }
  if (!y.ok) return { not: "HTTP " + y.status };
  const tip = (y.headers && y.headers.get && y.headers.get("content-type")) || "";
  if (tip && !/text\/html|application\/xhtml/i.test(tip)) return { not: "HTML değil: " + tip.slice(0, 60) };
  const uzunluk = +((y.headers && y.headers.get && y.headers.get("content-length")) || 0);
  if (uzunluk && uzunluk > INDIRME_TAVAN) return { not: "sayfa çok büyük" };
  let ham;
  try { ham = await y.text(); } catch (e) { return { not: "gövde okunamadı" }; }
  if (ham.length > INDIRME_TAVAN) return { not: "sayfa çok büyük" };
  const govde = govdeAyikla(ham);
  if (!govdeYeterli(govde)) return { not: `gövde çıkarılamadı (${govde.length} harf)` };
  return { govde };
}
