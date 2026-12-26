/* Haber makalesinden Türkçe okuma özeti üretir — SUNUCU tarafı.

   Ne işe yarıyor: uygulamada habere dokunulduğunda, internet olmasa da
   okunacak bir metin olsun. Önceden tek yapılabilen şey kaynağın sitesini
   açmaktı; o da çevrimdışı çalışmıyor.

   NE SAKLANIYOR, NE SAKLANMIYOR — bu ayrım bilerek yapıldı:
     Makalenin gövdesi sayfadan çekiliyor (haber_metin.mjs), modele veriliyor
     ve ATILIYOR. Dosyaya yazılan şey kaynağın yazısı değil, modelin KENDİ
     cümleleriyle yazdığı Türkçe özet. Sebebi: haber.json herkese açık bir
     depoda yayınlanıyor; Naval News / USNI / Defense News makalelerinin tam
     metnini oraya koymak onların yazısını yeniden yayınlamak olurdu. Özgün
     bağlantı her kayıtta duruyor, yani makalenin kendisi tek dokunuş uzakta.

   Kota: Gemini ücretsiz katmanı günde 20 istek veriyor. Bir istekte PARTI
   kadar makale özetleniyor ve bir koşumda en çok EN_COK_ISTEK istek atılıyor,
   yani günde en çok PARTI*EN_COK_ISTEK haber. Başlık çevirisi (haber_ceviri)
   bir istek daha yiyor; toplam kotanın altında kalıyor. 200 kayıtlık birikim
   bir günde değil, birkaç günde doluyor — en yeniden eskiye.

   Başarısızlık kayıt kaybettirmiyor: sayfa çekilemezse ya da özet denetimi
   geçemezse kayıtta "m" oluşmuyor, yalnız "mx" sayacı artıyor ve ertesi gün
   yeniden deneniyor. EN_COK_DENEME kez düşen haber bırakılıyor — çerez duvarı
   ya da JS ile çizilen sayfalar her gün yeniden denenip kota yemesin diye.

   Node 22+ (global fetch). Dış paket kullanmıyor. */

import { SOZLUK, modeleSor, saglayiciSec, ANAHTAR_ADI } from "./haber_ceviri.mjs";
import { sayfaCek } from "./haber_metin.mjs";

/* Özet kaç harf olsun. 900 harf ≈ 6-8 cümle: telefonda bir ekran dolusu,
   doyurucu bir okuma. Dosya tarafı: 200 kayıt × 900 ≈ 180 KB, uygulamanın
   localStorage tavanının (≈5 MB) rahat altında. */
export const OZET_TAVAN = 900;
/* Bundan kısa bir "özet" özet değildir: model malzeme bulamamış demektir. */
export const OZET_TABAN = 200;
/* Bir model isteğine kaç makale. Dört makale ≈ 12 bin harf girdi, cevap da
   4 × 900 harf — iki tarafta da belirteç tavanının altında. */
export const PARTI = 4;
/* Bir koşumda en çok kaç istek. PARTI ile çarpımı günlük haber sayısı. */
export const EN_COK_ISTEK = 3;
/* Bir haber için kaç kez sayfa çekmeyi denemeye değer. */
export const EN_COK_DENEME = 3;
/* Sayfalar arası bekleme: aynı siteden arka arkaya on istek atmayalım. */
export const BEKLEME = 1200;

/* ---------- saf kısım: ağ yok, sınamalar bunu çağırır ---------- */

/* Hangi kayıtlara özet aranacak. Liste zaten yeniden eskiye sıralı
   (haber_topla.birlestir), yani tavan en taze haberleri alıyor.
   Yerli/yabancı ayrımı YOK: Türkçe kaynağın haberi de özetleniyor, çünkü
   amaç çeviri değil çevrimdışı okunacak metin. */
export function ozetlenecek(kayitlar, tavan) {
  const sinir = tavan == null ? PARTI * EN_COK_ISTEK : tavan;
  const liste = [];
  (kayitlar || []).forEach((k, i) => {
    if (liste.length >= sinir) return;
    if (!k || !k.b || !k.u) return;
    if (k.m) return;                                  /* özeti var */
    if ((+k.mx || 0) >= EN_COK_DENEME) return;        /* denendi, olmuyor */
    liste.push({ i, b: k.b, u: k.u, d: k.d || "" });
  });
  return liste;
}

export function ozetYonerge() {
  const sozluk = SOZLUK.map(([e, t]) => `  ${e} = ${t}`).join("\n");
  return `Denizaltı, sonar ve sualtı akustiği haberlerini okuyup Türkçe özet yazıyorsun.
Okuyucu Türk; haberi kaynağın sitesine gitmeden, çevrimdışı okuyacak.

Kurallar:
- KENDİ cümlelerinle yaz. Makaleyi cümle cümle çevirme, paragraf kopyalama.
- Haberin içini boşaltma: kim, ne, nerede, ne zaman, kaç tane, hangi sınıf,
  hangi tersane, hangi tarih — sayılar ve adlar özete GİRSİN.
- 6-8 cümle, tek parça düz metin. Başlık, madde imi, "Özet:" gibi giriş yok.
- En çok ${OZET_TAVAN} harf. Daha kısa olabilir, uzun OLAMAZ.
- Haber dilinde yaz: yalın, abartısız. Kendi yorumunu, tahminini ekleme.
  Makalede olmayan bir şeyi yazma.
- Terimler için AŞAĞIDAKİ karşılıkları kullan. Kendi karşılığını uydurma.
- Özel adları (gemi, sınıf, tersane, kurum, yer) olduğu gibi bırak:
  "Virginia-class" → "Virginia sınıfı", "Naval Group" → "Naval Group".
- Kısaltmaları olduğu gibi bırak, parantezle açıklama ekleme.
- Verilen metin makale DEĞİLSE (çerez uyarısı, menü, abonelik duvarı, konuyla
  ilgisiz sayfa) o kayıt için "m" alanını BOŞ döndür. Uydurma.
- Her kaydı "i" numarasıyla döndür; hiçbirini atlama, numarayı değiştirme.

Terim sözlüğü:
${sozluk}`;
}

export function ozetIstekMetni(parti) {
  const g = (parti || []).map(p => ({ i: p.i, baslik: p.b, govde: p.govde }));
  return "Şu haberlerin her biri için Türkçe özet yaz:\n\n" + JSON.stringify(g, null, 1);
}

export const OZET_SEMA = {
  type: "object",
  properties: {
    ozetler: {
      type: "array",
      items: {
        type: "object",
        properties: {
          i: { type: "integer" },
          m: { type: "string" }
        },
        required: ["i", "m"],
        additionalProperties: false
      }
    }
  },
  required: ["ozetler"],
  additionalProperties: false
};

/* Türkçe mi: modelin İngilizce özet döndürmesine karşı kaba ama ucuz bir
   süzgeç. Türkçeye özgü harfler ve sık işlev kelimeleri aranıyor; İngilizce
   bir paragraf bunların hiçbirini toplayamıyor. */
const TURKCE_IZ = [/[ığşöçü]/i, /\bve\b/i, /\bbir\b/i, /\biçin\b/i, /\bolarak\b/i,
                   /\bile\b/i, /\bdaha\b/i, /(dır|dir|dur|dür|tır|tir)\b/i,
                   /(lar|ler)(ı|i|ın|in|a|e|da|de|dan|den)?\b/i];
export function turkceMi(s) {
  const m = String(s || "");
  return TURKCE_IZ.reduce((n, r) => n + (r.test(m) ? 1 : 0), 0) >= 3;
}

/* Cümle sonundan kırpar: yarım cümleyle bitmesin. Sonda tam cümle yoksa
   kelime sınırından kesip "…" koyuyor. */
export function ozetKirp(s, tavan) {
  const t = String(s || "").trim();
  const n = tavan == null ? OZET_TAVAN : tavan;
  if (t.length <= n) return t;
  const kesik = t.slice(0, n);
  const nokta = Math.max(kesik.lastIndexOf(". "), kesik.lastIndexOf("! "),
                         kesik.lastIndexOf("? "));
  if (nokta > n * 0.5) return kesik.slice(0, nokta + 1);
  const bosluk = kesik.lastIndexOf(" ");
  return (bosluk > n * 0.6 ? kesik.slice(0, bosluk) : kesik).replace(/[\s.,;:]+$/, "") + "…";
}

/* Modelin verdiği özetleri kayıtlara geri yazar. Her özet tek tek
   DENETLENİYOR; güvenmek yok.

   Denetimi geçemeyen kayıt "m" almıyor ve "mx" sayacı artıyor — yani yarın
   yeniden denenir, ama sonsuza kadar değil. */
export function ozetUygula(kayitlar, ozetler, istenenler) {
  const cikti = (kayitlar || []).map(k => ({ ...k }));
  const rapor = { yazilan: 0, atlanan: 0 };
  /* Cevapta hiç dönmeyen kayıtlar da "denendi" sayılmalı, yoksa model bir
     kaydı sürekli atlarsa o kayıt her gün yeniden sayfa çektirir. */
  const donen = new Set();
  for (const c of (ozetler || [])) {
    const i = c && c.i;
    if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || i >= cikti.length) {
      rapor.atlanan++; continue;
    }
    donen.add(i);
    const k = cikti[i];
    if (!k || k.m) { rapor.atlanan++; continue; }
    const ham = String(c.m == null ? "" : c.m).trim();
    /* Model "makale değil" dedi: boş döndürdü. */
    if (!ham) { k.mx = (+k.mx || 0) + 1; rapor.atlanan++; continue; }
    /* Çok kısa: özet değil. */
    if (ham.length < OZET_TABAN) { k.mx = (+k.mx || 0) + 1; rapor.atlanan++; continue; }
    /* Tavanı çok aşmışsa kuralı hiç dinlememiş demektir; biraz aşmışsa kırp. */
    if (ham.length > OZET_TAVAN * 2) { k.mx = (+k.mx || 0) + 1; rapor.atlanan++; continue; }
    if (!turkceMi(ham)) { k.mx = (+k.mx || 0) + 1; rapor.atlanan++; continue; }
    /* Kısa özetin (o) aynısını geri yollamışsa yeni bir şey üretmemiş. */
    if (k.o && ham === String(k.o).trim()) { k.mx = (+k.mx || 0) + 1; rapor.atlanan++; continue; }
    k.m = ozetKirp(ham, OZET_TAVAN);
    delete k.mx;                       /* oldu; sayaç dursun diye bir sebep yok */
    rapor.yazilan++;
  }
  for (const p of (istenenler || [])) {
    if (donen.has(p.i)) continue;
    const k = cikti[p.i];
    if (k && !k.m) { k.mx = (+k.mx || 0) + 1; rapor.atlanan++; }
  }
  return { kayitlar: cikti, rapor };
}

/* Listeyi PARTI'lik öbeklere böler. */
export function partilere(liste, boy) {
  const n = boy == null ? PARTI : boy, p = [];
  for (let i = 0; i < (liste || []).length; i += n) p.push(liste.slice(i, i + n));
  return p;
}

/* ---------- ağ ---------- */

const bekle = (ms) => new Promise(r => setTimeout(r, ms));

/* Seçilen haberlerin sayfalarını SIRAYLA indirir. Paralel gitmiyor: aynı
   siteye aynı anda yüklenmek kibarsız ve engellenme sebebi.
   Dönüş: { hazir: [{i,b,u,govde}], dusen: [i], notlar: [metin] } */
export async function govdeleriTopla(istenenler, secenek) {
  const s = secenek || {};
  const cek = s.sayfaCek || sayfaCek;
  const ara = s.bekleme == null ? BEKLEME : s.bekleme;
  const hazir = [], dusen = [], notlar = [];
  for (const p of (istenenler || [])) {
    const y = await cek(p.u, s);
    if (y && y.govde) hazir.push({ ...p, govde: y.govde });
    else {
      dusen.push(p.i);
      notlar.push(`${p.u.replace(/^https?:\/\//, "").split("/")[0]}: ${(y && y.not) || "?"}`);
    }
    if (ara) await bekle(ara);
  }
  return { hazir, dusen, notlar };
}

/* Bütün iş. Çağıran: haber_topla.mjs, çeviriden sonra.
   Dönüş: { kayitlar, not } — kayıtlar her hâlükârda geri geliyor. */
export async function ozetle(kayitlar, secenek) {
  const s = secenek || {};
  const istenen = ozetlenecek(kayitlar, s.tavan);
  if (!istenen.length) return { kayitlar, not: "özetlenecek kayıt yok" };

  /* Anahtar yoksa sayfa çekmeye HİÇ başlamıyoruz: anahtarsız bir koşumda on
     beş haber sitesine boşuna gidilmesin. modeleSor da aynı denetimi yapıyor
     ama o, sayfalar çekildikten sonra olurdu. */
  const ortam = s.ortam || process.env;
  const sagOn = s.saglayici || saglayiciSec(ortam);
  const anahtarAdi = ANAHTAR_ADI[sagOn];
  if (!anahtarAdi) return { kayitlar, not: `bilinmeyen sağlayıcı: ${sagOn}` };
  const anahtar = (s.anahtar === undefined ? (ortam[anahtarAdi] || "") : s.anahtar);
  if (!anahtar) return { kayitlar, not: `${anahtarAdi} yok, özet atlandı` };

  const { hazir, dusen, notlar } = await govdeleriTopla(istenen, s);
  let cikti = (kayitlar || []).map(k => ({ ...k }));
  for (const i of dusen) if (cikti[i] && !cikti[i].m) cikti[i].mx = (+cikti[i].mx || 0) + 1;

  if (!hazir.length) {
    return { kayitlar: cikti,
      not: `${istenen.length} haberin hiçbirinin gövdesi alınamadı` +
           (notlar.length ? ` · ${notlar.slice(0, 3).join(" · ")}` : "") };
  }

  const partiler = partilere(hazir, s.parti).slice(0, s.enCokIstek == null ? EN_COK_ISTEK : s.enCokIstek);
  let yazilan = 0, denenen = 0, belirtec = [], hata = [], sag = "";
  for (const parti of partiler) {
    const ham = await modeleSor(ozetYonerge(), ozetIstekMetni(parti), OZET_SEMA,
                                { ...s, saglayici: sagOn, anahtar, dusmeAdi: "özet" });
    sag = ham.saglayici || sag;
    if (ham.not) { hata.push(ham.not); continue; }
    const o = ham.veri;
    if (!o || !Array.isArray(o.ozetler)) { hata.push("cevapta özet listesi yok"); continue; }
    const sonuc = ozetUygula(cikti, o.ozetler, parti);
    cikti = sonuc.kayitlar;
    yazilan += sonuc.rapor.yazilan;
    denenen += parti.length;
    if (ham.belirtec) belirtec.push(ham.belirtec);
  }

  const parcalar = [`${sag || "model"}: ${yazilan}/${denenen || hazir.length} habere özet yazıldı`];
  /* Hangi sitenin neden düştüğü günlüğe YAZILIYOR. Ölçüldü (2026-12-26):
     yerelde 8 kaynaktan 7'si gövde veriyor, GitHub Actions'tan 12 sayfanın
     7'si düşüyor — en büyük kaynak olan navalnews.com dahil. Sebebi not
     edilmeden "7 sayfa alınamadı" demek, tahmin etmekten başka bir şey
     bırakmıyordu: 403 mü, zaman aşımı mı, yönlendirme mi? Artık yazıyor. */
  if (dusen.length) {
    parcalar.push(`${dusen.length} sayfa alınamadı` +
                  (notlar.length ? ` (${notlar.slice(0, 6).join(" · ")})` : ""));
  }
  if (hata.length) parcalar.push(hata.slice(0, 2).join(" · "));
  if (belirtec.length) parcalar.push(belirtec.join(" + "));
  return { kayitlar: cikti, not: parcalar.join(" · ") };
}
