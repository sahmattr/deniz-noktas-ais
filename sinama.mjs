/* Toplayıcı sınaması: gerçek ağ yok, sahte WebSocket var.
   Sorduğu şey tek: aisstream anlık reddettiğinde tur düşüyor mu?  */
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

const kos = (reddet, ortam = {}) => {
  mkdirSync("sinama_cikti", { recursive: true });
  writeFileSync("sinama_on.mjs", sahteWs(reddet));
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
rmSync("sinama_on.mjs", { force: true });
rmSync("sinama_cikti", { recursive: true, force: true });
console.log(`${gecti} geçti, ${kaldi} kaldı.`);
process.exit(kaldi ? 1 : 0);
