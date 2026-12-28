/* Toplayıcı sınaması: gerçek ağ yok, sahte WebSocket var.
   Sorduğu şey: bir kaynak reddettiğinde, sustuğunda ya da anlık arıza
   verdiğinde tur düşüyor mu? Beklemeler gerçek süresiyle yaşanmaz: sahte
   ortam zamanlayıcıyı bin kat hızlandırıyor (90 sn → 90 ms). */
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { writeFileSync, readFileSync, rmSync, mkdirSync } from "node:fs";

let gecti = 0, kaldi = 0;
const ok = (ad, dogru, ek) => { if (dogru) { gecti++; console.log("  ✓ " + ad); }
  else { kaldi++; console.log("  ✗ " + ad + (ek ? " — " + ek : "")); } };

/* Sahte WebSocket: ilk N bağlantıyı anında reddeder, sonrakilerde gemi yollar. */
const sahteWs = (reddet) => `
globalThis.__red = ${reddet};
globalThis.WebSocket = class {
  constructor(){ this.binaryType=""; setTimeout(()=>{
    if (globalThis.__red-- > 0) { this.onerror && this.onerror({}); return; }
    this.onopen && this.onopen();
    this.onmessage && this.onmessage({data: JSON.stringify({MessageType:"SubscriptionConfirmation"})});
    this.onmessage && this.onmessage({data: JSON.stringify({MessageType:"PositionReport",
      MetaData:{MMSI:271000001, ShipName:"DENEME", latitude:40.8, longitude:28.3, time_utc:new Date().toISOString()},
      Message:{PositionReport:{Sog:8, Cog:90, TrueHeading:90, NavigationalStatus:0}}})});
    setTimeout(()=>{ this.onclose && this.onclose({code:1000, reason:"bitti"}); }, 20);
  },1); }
  send(){} close(){}
};`;

/* Sahte aisstream (kip: "sus" onaylayıp susar, "yok" hiç bağlanmaz) ve sahte
   Pelyr: `plan` sıradaki yanıtların listesi. Sayı → o HTTP durumu, "ag" → ağ
   hatası, "gemi" → bir gemi. Liste bitince son yanıt tekrarlanır. */
const sahteIki = (kip, plan) => `
const gercek = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => gercek(f, (ms || 0) / 1000, ...a);
globalThis.WebSocket = class {
  constructor(){ console.log("SAHTE baglanti"); gercek(()=>{
    if (${JSON.stringify(kip)} === "yok") { this.onerror && this.onerror({}); return; }
    this.onopen && this.onopen();
    this.onmessage && this.onmessage({data: JSON.stringify({MessageType:"SubscriptionConfirmation"})});
  },1); }
  send(){} close(){}
};
const plan = ${JSON.stringify(plan)}; let n = 0;
globalThis.fetch = async () => {
  const c = plan[Math.min(n++, plan.length - 1)];
  console.log("SAHTE istek " + c);
  if (c === "ag") throw new TypeError("fetch failed");
  if (c !== "gemi") return { ok:false, status:c, json: async()=>({}),
    headers:{ get: ad => c === 429 && ad === "retry-after" ? "53" : null } };
  return { ok:true, status:200, headers:{get:()=>null}, json: async()=>({ vessels:[
    { mmsi: 271000100 + n, position:{ lat:40.9, lon:28.9, ts:new Date().toISOString() } }] }) };
};`;

const kos = (reddet, ortam = {}, hazirlik = sahteWs(reddet)) => {
  mkdirSync("sinama_cikti", { recursive: true });
  writeFileSync("sinama_on.mjs", hazirlik);
  /* stdout ve stderr'in İKİSİ de lazım: deneme uyarıları stderr'e gidiyor. */
  const r = spawnSync(process.execPath,
    ["--import", "./sinama_on.mjs", "ais_topla.mjs", "sinama_cikti/ais.json"],
    { env: { ...process.env, AIS_ANAHTAR: "sahte", PELYR_ANAHTAR: "",
             AIS_DENEME_ARA: "0", ...ortam },
      encoding: "utf8", timeout: 120000 });
  return { kod: r.status, cikti: (r.stdout || "") + (r.stderr || "") };
};

console.log("AIS toplayıcı");
/* 1) sağlam bağlantı: tur yazılır */
{
  const r = kos(0);
  ok("bağlantı sağlamken tur yazılıyor", r.kod === 0, `çıkış ${r.kod}`);
  ok("çıktı dosyası gemi içeriyor",
     (() => { try { return JSON.parse(readFileSync("sinama_cikti/ais.json","utf8")).gemiler.length > 0; }
              catch (e) { return false; } })());
}
/* 2) İLK bağlantı reddedilirse: eskiden tur düşerdi, şimdi yeniden deneniyor */
{
  const r = kos(1);
  ok("ilk bağlantı reddedilince yeniden deneniyor", r.kod === 0, `çıkış ${r.kod}`);
  ok("yeniden deneme loga yazılıyor", /denemesi 1\/3 olmadı/.test(r.cikti));
}
/* 3) Bütün denemeler reddedilir ve başka kaynak yoksa: tur DÜŞMELİ */
{
  const r = kos(9);
  ok("tüm denemeler tutmazsa tur düşüyor", r.kod === 1, `çıkış ${r.kod}`);
  ok("sebebi açıkça yazılıyor", /hiçbir canlı kaynaktan gemi gelmedi/.test(r.cikti));
}
const say = (r, desen) => (r.cikti.match(desen) || []).length;
const PELYR = { PELYR_ANAHTAR: "sahte" };
const dosya = () => JSON.parse(readFileSync("sinama_cikti/ais.json", "utf8"));
/* 4) 28 Aralık 2026 arızası: aisstream susuyor, Pelyr anlık 502 veriyor */
{
  rmSync("sinama_cikti", { recursive: true, force: true });
  const r = kos(0, PELYR, sahteIki("sus", [502, 502, "gemi"]));
  ok("Pelyr anlık 502 verince beklenip yeniden deneniyor, tur yazılıyor",
     r.kod === 0 && dosya().gemiler.length === 8, `çıkış ${r.kod}`);
  ok("susan aisstream'e bir kez bağlanılıyor", say(r, /SAHTE baglanti/g) === 1);
  ok("susan aisstream kaynak diye yazılmıyor", r.kod === 0 && dosya().kaynak === "pelyr.com");
}
/* 5) Pelyr uzun süre çökükse tur yine düşmeli, ama bekleme payı bir kez harcanmalı */
{
  const r = kos(0, PELYR, sahteIki("sus", [502]));
  ok("Pelyr hiç dönmezse tur düşüyor", r.kod === 1, `çıkış ${r.kod}`);
  ok("bekleme payı bütün kutular için ortak", say(r, /sn sonra yeniden/g) === 4);
}
/* 6) Ağ hatası da geçici sayılıyor; geçersiz anahtar (401) sayılmıyor */
{
  ok("ağ hatasından sonra yeniden deneniyor", kos(0, PELYR, sahteIki("sus", ["ag", "gemi"])).kod === 0);
  const r = kos(0, PELYR, sahteIki("sus", [401]));
  ok("401'de beklenmiyor, tur düşüyor", r.kod === 1 && say(r, /sn sonra yeniden/g) === 0);
}
/* 7) aisstream kapandıktan sonra: bağlantı yok, tur daha erken başlıyor ve
      İLK kutu 429 görebiliyor. Eskiden ilk kutunun 429'u bütün Pelyr'i atlatıyordu. */
{
  const r = kos(0, PELYR, sahteIki("yok", [429, "gemi"]));
  ok("ilk kutuda 429 gelince beklenip deneniyor", r.kod === 0, `çıkış ${r.kod}`);
  const b = kos(0, { ...PELYR, AIS_ANAHTAR: "" }, sahteIki("yok", ["gemi"]));
  ok("aisstream anahtarı silinince Pelyr tek başına yetiyor",
     b.kod === 0 && say(b, /SAHTE baglanti/g) === 0, `çıkış ${b.kod}`);
}
rmSync("sinama_on.mjs", { force: true });
rmSync("sinama_cikti", { recursive: true, force: true });
console.log(`${gecti} geçti, ${kaldi} kaldı.`);
process.exit(kaldi ? 1 : 0);
