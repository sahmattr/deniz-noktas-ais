/* İngilizce haber başlık ve özetlerini Türkçeye çevirir — SUNUCU tarafı.

   Neden sunucuda: uygulama çevrimdışı çalışıyor, telefonda çeviri yapamaz;
   ayrıca anahtar telefona konulamaz. Çeviri günde bir kez, haberler
   toplandıktan hemen sonra, haber.json yazılmadan önce yapılıyor. Uygulama
   dosyayı zaten Türkçe indiriyor.

   Neden bu iş en başta YAPILMIYORDU: makine çevirisi askeri terimlerde
   güvenilmez — "towed array" "çekilmiş sıralama", "conning tower" "kondüsyon
   kulesi" olur ve haber yanlış okunur. O yüzden çeviri düz bir çeviri
   servisine değil, aşağıdaki SOZLUK'le birlikte bir dil modeline veriliyor:
   terimlerin karşılığı tahmine bırakılmıyor, veriliyor.

   Özgün İngilizce metin dosyada TUTULMUYOR (kullanıcının kararı). Bağlantı
   duruyor, yani özgün haber her zaman tek dokunuş uzakta.

   Çeviri BAŞARISIZ olursa kayıt atılmıyor: İngilizce hâli kalıyor ve "c"
   damgası konmuyor, böylece ertesi gün yeniden denenir. Yani en kötü hâl
   "çeviri bir gün gecikti", "haber kayboldu" değil.

   Anahtar yoksa (yerel koşum, çatallanmış depo) çeviri sessizce atlanıyor.
   Betik anahtarsız da çalışır; yalnız haberler İngilizce kalır.

   İKİ SAĞLAYICI var, ikisi de aynı SOZLUK'ü ve aynı yönergeyi kullanıyor:

     GEMINI_API_KEY  → Google Gemini, ücretsiz katman (günde 20 istek). Çeviri
                       günde TEK istek, yani kota rahat yetiyor. Ortamda bu
                       anahtar varsa varsayılan budur — bedava olan kazanır.
     ANTHROPIC_API_KEY → Claude. Terim doğruluğu daha yüksek ama ücretli.

   İkisi de varsa Gemini seçilir; ANTHROPIC'i zorlamak için
   cevir(kayitlar, { saglayici: "anthropic" }).

   Gemini'ye resmi SDK ile değil düz REST ile gidiliyor: iş akışına kurulacak
   paket kalmıyor, Node 22'nin kendi fetch'i yetiyor. */

/* Terim sözlüğü. Sol taraf beslemede geçen İngilizce kalıp, sağ taraf
   kullanılması İSTENEN Türkçe karşılık. Modele kural olarak veriliyor.
   Ölçüldü (2026-12-11): sözlük verilmeden "towed array" "çekilen dizi",
   "conning tower" "komuta kulesi", "sail" "yelkenli" çıkıyordu. */
export const SOZLUK = [
  ["submarine", "denizaltı"],
  ["attack submarine / SSN", "nükleer saldırı denizaltısı (SSN)"],
  ["ballistic missile submarine / SSBN", "balistik füze denizaltısı (SSBN)"],
  ["diesel-electric submarine / SSK", "dizel-elektrik denizaltı (SSK)"],
  ["air-independent propulsion (AIP)", "havadan bağımsız tahrik (AIP)"],
  ["anti-submarine warfare (ASW)", "denizaltı savunma harbi (DSH)"],
  ["sonar", "sonar"],
  ["passive sonar", "edilgen sonar"],
  ["active sonar", "etkin sonar"],
  ["bow sonar", "baş sonarı"],
  ["hull-mounted sonar", "gövde sonarı"],
  ["towed array", "çekili dizi"],
  ["flank array", "yan dizi"],
  ["variable depth sonar", "değişken derinlikli sonar"],
  ["sonobuoy", "sonoşamandıra"],
  ["hydrophone", "hidrofon"],
  ["acoustic signature", "akustik imza"],
  ["cavitation", "kavitasyon"],
  ["thermocline / layer", "termoklin / katman"],
  ["torpedo", "torpido"],
  ["torpedo tube", "torpido kovanı"],
  ["depth charge", "denizaltı bombası"],
  ["mine countermeasures (MCM)", "mayın karşı tedbirleri"],
  ["conning tower", "kumanda kulesi"],
  ["sail (of a submarine)", "kule"],
  ["snorkel", "şnorkel"],
  ["periscope", "periskop"],
  ["unmanned/autonomous underwater vehicle (UUV/AUV)", "insansız sualtı aracı (İSA)"],
  ["seabed", "deniz tabanı"],
  ["bathymetry", "batimetri"],
  ["littoral", "kıyı suları"],
  ["deterrent patrol", "caydırıcılık devriyesi"],
  ["sea trials", "deniz denemeleri"],
  ["commissioning", "hizmete girme"],
  ["keel laying", "omurga kesimi"],
  ["launch (of a ship)", "denize indirme"],
  ["displacement", "deplasman"],
  ["fleet", "filo"],
  ["shipyard", "tersane"],
  ["submarine cable", "denizaltı kablosu"]
];

/* Kuruşlar mertebesinde bir iş: günde ~12 kayıt, her biri başlık + 200 harf.
   Daha iyi çeviri isteyen "claude-opus-5-5" yazar; aylık maliyet birkaç
   kuruştan birkaç liraya çıkar, API şekli aynı kalır. */
export const CEVIRI_MODEL = "claude-haiku-5-5";

/* Özet çeviride uzayabilir; dosya şişmesin diye tavan. */
export const OZET_TAVAN = 200;

/* Yapılandırılmış çıktı şeması: model serbest metin değil, tam bu biçimi
   döndürmek zorunda. "i" kayıdın sıra numarası — eşleştirme ona göre. */
export const SEMA = {
  type: "object",
  properties: {
    ceviriler: {
      type: "array",
      items: {
        type: "object",
        properties: {
          i: { type: "integer" },
          b: { type: "string" },
          o: { type: "string" }
        },
        required: ["i", "b", "o"],
        additionalProperties: false
      }
    }
  },
  required: ["ceviriler"],
  additionalProperties: false
};

/* Gemini tarafı. Model kimliği araştırma ajanının koşum günlüğünde doğrulandı:
   bu kimlikle yapılan istekler "model yok" değil kota hatası alıyor, yani ad
   geçerli. Değiştirmek isteyen GEMINI_MODEL ortam değişkenini verir. */
export const GEMINI_MODEL = "gemini-3.5-flash";
export const GEMINI_UC = "https://generativelanguage.googleapis.com/v1beta/models";

/* Gemini'nin responseSchema'sı OpenAPI'nin bir alt kümesi ve
   "additionalProperties" anahtarını KABUL ETMİYOR — gönderilirse istek 400
   ile geri geliyor. SEMA'ya dokunmuyoruz (Anthropic onu istiyor, sınama da
   onu denetliyor); kopyasından ayıklıyoruz. */
export function semaGemini(sema) {
  if (Array.isArray(sema)) return sema.map(semaGemini);
  if (!sema || typeof sema !== "object") return sema;
  const o = {};
  for (const [k, v] of Object.entries(sema)) {
    if (k === "additionalProperties") continue;
    o[k] = semaGemini(v);
  }
  return o;
}

/* Hangi sağlayıcı koşacak. Bedava olan öncelikli. */
export function saglayiciSec(ortam) {
  const o = ortam || {};
  if (o.GEMINI_API_KEY) return "gemini";
  return "anthropic";
}

export const ANAHTAR_ADI = { gemini: "GEMINI_API_KEY", anthropic: "ANTHROPIC_API_KEY" };

/* ---------- saf kısım: ağ yok, sınamalar bunu çağırır ---------- */

/* Hangi kayıtlar çevrilecek: Türkçe kaynaklar değil, zaten çevrilmiş olanlar
   değil. Dizin numarası da dönüyor, cevap ona göre geri yazılacak. */
export function cevrilecek(kayitlar) {
  const liste = [];
  (kayitlar || []).forEach((k, i) => {
    if (!k || k.c) return;                 /* c: çevrildi damgası */
    if (k.d === "tr") return;              /* yerli kaynak, çeviri gerekmiyor */
    if (!k.b) return;
    liste.push({ i, b: k.b, o: k.o || "" });
  });
  return liste;
}

export function yonerge() {
  const sozluk = SOZLUK.map(([e, t]) => `  ${e} = ${t}`).join("\n");
  return `Denizaltı, sonar ve sualtı akustiği haberlerini İngilizceden Türkçeye çeviriyorsun.

Kurallar:
- Terimler için AŞAĞIDAKİ karşılıkları kullan. Kendi karşılığını uydurma.
- Haber dilinde yaz: kısa, yalın, abartısız. Yorum ekleme, haberi uzatma.
- Özel adları (gemi, sınıf, tersane, kurum, yer) ÇEVİRMEDEN bırak: "Virginia-class" → "Virginia sınıfı", "Naval Group" → "Naval Group".
- Kısaltmaları olduğu gibi bırak, parantezle açıklama ekleme.
- Özet en çok ${OZET_TAVAN} harf olsun. Özgün özet "…" ile yarım bitiyorsa çeviri de yarım bitebilir.
- Özet boşsa boş döndür.
- Her kaydı "i" numarasıyla döndür; hiçbirini atlama, sıra numarasını değiştirme.

Terim sözlüğü:
${sozluk}`;
}

export function istekMetni(cevrilecekler) {
  return "Şu kayıtları çevir:\n\n" + JSON.stringify(cevrilecekler, null, 1);
}

/* Modelin verdiği çeviriyi kayıtlara geri yazar.

   Her çeviri tek tek DENETLENİYOR; güvenmek yok. Boş, İngilizcenin aynısı ya
   da uzunluğu saçmalamış bir başlık kabul edilmiyor — o kayıt İngilizce
   kalıyor ve damgalanmıyor, ertesi gün yeniden denenir. */
export function cevapUygula(kayitlar, ceviriler, kirp) {
  const cikti = (kayitlar || []).map(k => ({ ...k }));
  const rapor = { yazilan: 0, atlanan: 0 };
  for (const c of (ceviriler || [])) {
    /* Tip zorlaması yok: "0" metni Number() ile 0'a dönüp dizini kabul
       ettiriyordu. Şema sayı istiyor, gelen de sayı olmalı. */
    const i = c && c.i;
    if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || i >= cikti.length) {
      rapor.atlanan++; continue;
    }
    const k = cikti[i];
    if (!k || k.c || k.d === "tr") { rapor.atlanan++; continue; }
    const b = String(c.b == null ? "" : c.b).trim();
    if (!b) { rapor.atlanan++; continue; }
    /* Aynı metin geri geldi: çeviri olmamış. */
    if (b === String(k.b || "").trim()) { rapor.atlanan++; continue; }
    /* Uzunluk makul mü: çeviri özgün başlığın yarısı ile üç katı arasında. */
    const n = String(k.b || "").length;
    if (b.length < n * 0.4 || b.length > n * 3 + 20) { rapor.atlanan++; continue; }
    k.b = b;
    const o = String(c.o == null ? "" : c.o).trim();
    k.o = o ? (kirp ? kirp(o, OZET_TAVAN) : o.slice(0, OZET_TAVAN)) : "";
    k.c = 1;
    rapor.yazilan++;
  }
  return { kayitlar: cikti, rapor };
}

/* ---------- ağ ---------- */

/* Ağ isteği ne kadar beklesin. Günlük iş akışının asılı kalmaması için tavan
   konuyor: çeviri gecikebilir, toplama gecikemez. */
export const ZAMAN_ASIMI = 90000;

/* Claude. Resmi SDK kullanılıyor; iş akışı onu kurulum adımında yüklüyor.
   Paket yoksa çeviri atlanıyor, toplama düşmüyor.
   Dönüş: { veri, belirtec } ya da { not } — "not" varsa cevap alınamadı. */
async function anthropicSor(yonergeMetni, kullaniciMetni, sema, anahtar, s) {
  let Anthropic;
  try {
    ({ default: Anthropic } = await import("@anthropic-ai/sdk"));
  } catch (e) {
    return { not: "@anthropic-ai/sdk kurulu değil, çeviri atlandı" };
  }

  const istemci = new Anthropic({ apiKey: anahtar });
  const cevap = await istemci.messages.create({
    model: s.model || CEVIRI_MODEL,
    max_tokens: 16000,
    system: yonergeMetni,
    output_config: { effort: "low", format: { type: "json_schema", schema: sema } },
    messages: [{ role: "user", content: kullaniciMetni }]
  });

  /* Güvenlik sınıflandırıcısı isteği geri çevirebilir: askeri haber.
     Sunucu tarafı yedek yok, o yüzden sessizce İngilizce kalıyor. */
  if (cevap.stop_reason === "refusal") {
    const d = cevap.stop_details;
    return { not: `model çeviriyi reddetti (${(d && d.category) || "?"}), İngilizce kaldı` };
  }
  if (cevap.stop_reason === "max_tokens") {
    return { not: "cevap yarıda kesildi, çeviri atlandı" };
  }

  const metin = (cevap.content || []).filter(b => b && b.type === "text")
    .map(b => b.text).join("");
  const u = cevap.usage;
  return {
    veri: JSON.parse(metin),
    belirtec: u ? `${u.input_tokens} girdi / ${u.output_tokens} çıktı belirteç` : ""
  };
}

/* Gemini, ücretsiz katman. SDK yok: düz REST, Node 22'nin kendi fetch'i.
   Anahtar başlıkta gidiyor, URL'de DEĞİL — sorgu dizgesindeki anahtar günlüğe
   ve ara sunucu kayıtlarına sızar. */
async function geminiSor(yonergeMetni, kullaniciMetni, sema, anahtar, s) {
  const model = s.model || process.env.GEMINI_MODEL || GEMINI_MODEL;
  const y = await fetch(`${GEMINI_UC}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": anahtar },
    signal: AbortSignal.timeout(ZAMAN_ASIMI),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: yonergeMetni }] },
      contents: [{ role: "user", parts: [{ text: kullaniciMetni }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: semaGemini(sema),
        maxOutputTokens: 16000,
        temperature: 0
      }
    })
  });

  if (!y.ok) {
    /* Gövdede anahtar geçmez ama yine de kırpıyoruz: günlük okunabilir kalsın. */
    const g = await y.text().catch(() => "");
    return { not: `Gemini ${y.status}: ${g.replace(/\s+/g, " ").slice(0, 300)}` };
  }

  const c = await y.json();
  /* İstek daha modele girmeden süzgece takıldıysa cevap adaysız gelir. */
  const engel = c && c.promptFeedback && c.promptFeedback.blockReason;
  if (engel) return { not: `Gemini isteği engelledi (${engel}), İngilizce kaldı` };

  const aday = ((c && c.candidates) || [])[0];
  if (!aday) return { not: "Gemini adaysız cevap döndürdü, İngilizce kaldı" };
  /* MAX_TOKENS görülürse: bu ailede düşünme belirteçleri de bu bütçeden
     yeniyor olabilir. O durumda generationConfig'e
     thinkingConfig: { thinkingBudget: 0 } eklenir. */
  if (aday.finishReason && aday.finishReason !== "STOP") {
    return { not: `Gemini cevabı yarıda bitti (${aday.finishReason}), İngilizce kaldı` };
  }

  const metin = ((aday.content && aday.content.parts) || [])
    .map(p => p && p.text).filter(Boolean).join("");
  if (!metin) return { not: "Gemini boş metin döndürdü, İngilizce kaldı" };
  const k = (c && c.usageMetadata) || {};
  return {
    veri: JSON.parse(metin),
    belirtec: `${k.promptTokenCount || 0} girdi / ${k.candidatesTokenCount || 0} çıktı belirteç`
  };
}

/* Sağlayıcı seçimi, anahtar okuma ve istek: TEK KAPI. Hem başlık/özet çevirisi
   (aşağıdaki cevir) hem de makale özeti (haber_ozet.mjs) buradan geçiyor —
   sağlayıcı mantığı iki yere kopyalanmasın ve ikisi de aynı ücretsiz katmanı
   kullansın diye.

   "dusmeAdi" yalnız günlük metni için: çağıran "çeviri" ya da "özet" yazıyor,
   not da "çeviri düştü: ..." diye okunuyor.

   Dönüş: { veri, belirtec, saglayici } ya da { not, saglayici }. */
export async function modeleSor(yonergeMetni, kullaniciMetni, sema, secenek) {
  const s = secenek || {};
  const ortam = s.ortam || process.env;
  const sag = s.saglayici || saglayiciSec(ortam);
  const ad = ANAHTAR_ADI[sag];
  const isim = s.dusmeAdi || "istek";
  if (!ad) return { not: `bilinmeyen sağlayıcı: ${sag}`, saglayici: sag };
  /* anahtar açıkça verildiyse o geçerli — boş dizge de "anahtar yok" demektir.
     Yoksa ortamdan okunur. Sınama anahtarı boş vererek ağa çıkmadan dönüyor. */
  const anahtar = (s.anahtar === undefined ? (ortam[ad] || "") : s.anahtar);
  if (!anahtar) return { not: `${ad} yok, ${isim} atlandı`, saglayici: sag };
  try {
    const ham = sag === "gemini"
      ? await geminiSor(yonergeMetni, kullaniciMetni, sema, anahtar, s)
      : await anthropicSor(yonergeMetni, kullaniciMetni, sema, anahtar, s);
    return { ...ham, saglayici: sag };
  } catch (e) {
    return { not: `${isim} düştü: ` + ((e && e.message) || e), saglayici: sag };
  }
}

/* Tek istek, tüm kayıtlar birlikte: hem ucuz hem de sözlük bir kez gidiyor. */
export async function cevir(kayitlar, secenek) {
  const s = secenek || {};
  const ortam = s.ortam || process.env;
  const sag = s.saglayici || saglayiciSec(ortam);
  const ad = ANAHTAR_ADI[sag];
  if (!ad) return { kayitlar, not: `bilinmeyen sağlayıcı: ${sag}` };
  /* anahtar açıkça verildiyse o geçerli — boş dizge de "anahtar yok" demektir.
     Yoksa ortamdan okunur. Sınama anahtarı boş vererek ağa çıkmadan dönüyor. */
  const anahtar = (s.anahtar === undefined ? (ortam[ad] || "") : s.anahtar);
  const istenen = cevrilecek(kayitlar);
  if (!istenen.length) return { kayitlar, not: "çevrilecek kayıt yok" };
  if (!anahtar) return { kayitlar, not: `${ad} yok, çeviri atlandı` };

  const ham = await modeleSor(yonerge(), istekMetni(istenen), SEMA,
                              { ...s, saglayici: sag, anahtar, dusmeAdi: "çeviri" });
  if (ham.not) return { kayitlar, not: `${sag}: ${ham.not}` };
  const o = ham.veri;
  if (!o || !Array.isArray(o.ceviriler)) {
    return { kayitlar, not: `${sag}: cevapta çeviri listesi yok` };
  }

  const sonuc = cevapUygula(kayitlar, o.ceviriler, s.kirp);
  const kalan = istenen.length - sonuc.rapor.yazilan;
  return {
    kayitlar: sonuc.kayitlar,
    not: `${sag}: ${sonuc.rapor.yazilan}/${istenen.length} kayıt çevrildi` +
         (kalan ? ` (${kalan} kayıt denetimi geçmedi, İngilizce kaldı)` : "") +
         (ham.belirtec ? ` · ${ham.belirtec}` : "")
  };
}
