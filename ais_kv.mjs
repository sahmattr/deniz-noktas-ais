/* Gemi dosyasını Cloudflare KV'ye yazar ya da oradan okur. Uygulama dosyayı kendi
   adresinden, girişin arkasından alıyor; bu betik o dosyayı oraya koyan yarısı.

     node ais_kv.mjs yaz cikti/ais.json
     node ais_kv.mjs oku onceki.json

   Ortam: CF_HESAP (hesap kimliği), CF_ANAHTAR (yalnız "Workers KV Storage" yetkili
   jeton), KV_KIMLIK (KV alanının kimliği). Biri eksikse 3 ile çıkar: "kurulmamış"
   arıza değildir, çağıran ona göre davranır. Hiçbir değer günlüğe yazılmaz. */
import { readFileSync, writeFileSync } from "node:fs";

const [, , is, dosya] = process.argv;
const { CF_HESAP, CF_ANAHTAR, KV_KIMLIK } = process.env;
const KOK = process.env.CF_KOK || "https://api.cloudflare.com/client/v4";
const ARALAR = (process.env.KV_ARALAR || "3,10,30").split(",").map(Number);
const bekle = (sn) => new Promise((r) => setTimeout(r, sn * 1000));

if (!["yaz", "oku"].includes(is) || !dosya) { console.error("kullanım: ais_kv.mjs yaz|oku <dosya>"); process.exit(1); }
if (!CF_HESAP || !CF_ANAHTAR || !KV_KIMLIK) { console.log("kapalı dosya kurulmamış, atlandı"); process.exit(3); }

const adres = `${KOK}/accounts/${encodeURIComponent(CF_HESAP.trim())}/storage/kv/namespaces/`
            + `${encodeURIComponent(KV_KIMLIK.trim())}/values/ais.json`;
const basliklar = { Authorization: `Bearer ${CF_ANAHTAR.trim()}` };

/* 429 ve 5xx ile ağ hatası geçicidir, beklenip yeniden denenir. 4xx kalıcıdır:
   jeton, yetki ya da kimlik yanlıştır, beklemek düzeltmez. */
async function iste(ayar) {
  let son = "";
  for (let i = 0; ; i++) {
    try {
      const y = await fetch(adres, { ...ayar, signal: AbortSignal.timeout(60000) });
      if (y.ok || y.status === 404 && is === "oku") return y;
      const ayrinti = await y.json().then((o) => (o.errors || []).map((e) => `${e.code} ${e.message}`).join("; ")).catch(() => "");
      son = `HTTP ${y.status}${ayrinti ? ` (${ayrinti})` : ""}`;
      if (y.status !== 429 && y.status < 500) break;
    } catch (h) { son = `ağ hatası (${h.name})`; }
    if (i >= ARALAR.length) break;
    console.log(`KV ${son}, ${ARALAR[i]} sn sonra yeniden`);
    await bekle(ARALAR[i]);
  }
  console.error(`KV ${is === "yaz" ? "yazılamadı" : "okunamadı"}: ${son}`);
  process.exit(1);
}

if (is === "yaz") {
  const govde = readFileSync(dosya, "utf8");
  const n = JSON.parse(govde).gemiler.length;          /* bozuk ya da boş dosya yayına çıkmasın */
  if (!n) { console.error("dosyada gemi yok, yazılmadı"); process.exit(1); }
  await iste({ method: "PUT", headers: { ...basliklar, "Content-Type": "application/json" }, body: govde });
  console.log(`kapalı dosya yazıldı (${n} gemi)`);
} else {
  const y = await iste({ headers: basliklar });
  if (y.status === 404) { console.log("kapalı dosya henüz yok"); process.exit(0); }
  const govde = await y.text();
  JSON.parse(govde);
  writeFileSync(dosya, govde, "utf8");
  console.log("önceki görüntü kapalı dosyadan alındı");
}
process.exit(0);
