/* node ais_kv_sina.mjs — KV betiği ve ais.yml'deki yayın anahtarı, sahte sunucuyla. */
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
let gecti = 0, kaldi = 0;
const ok = (ad, k, not = "") => { if (k) gecti++; else { kaldi++; console.log(`KALDI: ${ad} ${not}`); } };
const T = mkdtempSync(join(tmpdir(), "kv-")), GEMI = JSON.stringify({ surum: 1, t: 1, gemiler: [{ m: 1 }] });
writeFileSync(join(T, "ais.json"), GEMI); writeFileSync(join(T, "bos.json"), '{"gemiler":[]}');
let sira = [], gelen = [], depo = null;
const S = http.createServer((q, y) => { let g = ""; q.on("data", (d) => (g += d)); q.on("end", () => {
  gelen.push({ m: q.method, u: q.url, a: q.headers.authorization, g });
  const kod = sira.length ? sira.shift() : 200;
  if (kod !== 200) { y.writeHead(kod); return y.end(JSON.stringify({ errors: [{ code: 10000, message: "Authentication error" }] })); }
  if (q.method === "PUT") { depo = g; return y.end('{"success":true}'); }
  if (depo == null) { y.writeHead(404); return y.end("{}"); } y.end(depo); }); });
await new Promise((r) => S.listen(0, r));
const ORTAM = { CF_HESAP: "hesapGIZLI", CF_ANAHTAR: "jetonGIZLI", KV_KIMLIK: "alan1",
                CF_KOK: `http://127.0.0.1:${S.address().port}`, KV_ARALAR: "0,0,0" };
const calis = (kom, arg, env = {}, cwd) => new Promise((r) => { let c = "";
  const p = spawn(kom, arg, { env: { ...process.env, ...ORTAM, ...env }, cwd });
  p.stdout.on("data", (d) => (c += d)); p.stderr.on("data", (d) => (c += d)); p.on("close", (kod) => r({ kod, c })); });
const kv = (is, d, env) => { gelen = []; return calis("node", ["ais_kv.mjs", is, join(T, d)], env); };

let r = await kv("oku", "o.json"); ok("dosya henüz yokken okuma arıza değil", r.kod === 0 && !existsSync(join(T, "o.json")));
r = await kv("yaz", "ais.json");
ok("dosya doğru adrese, jeton başlıkta yazılıyor", r.kod === 0 && gelen[0].m === "PUT" && depo === GEMI
   && gelen[0].u === "/accounts/hesapGIZLI/storage/kv/namespaces/alan1/values/ais.json" && gelen[0].a === "Bearer jetonGIZLI", r.c);
r = await kv("oku", "o.json"); ok("yazılan aynen geri okunuyor", r.kod === 0 && readFileSync(join(T, "o.json"), "utf8") === GEMI);
sira = [503, 429]; r = await kv("yaz", "ais.json"); ok("5xx ve 429 yeniden deneniyor", r.kod === 0 && gelen.length === 3);
sira = [403, 403]; r = await kv("yaz", "ais.json");
ok("403'te beklenmiyor, sebep yazılıyor, gizli yazılmıyor", r.kod === 1 && gelen.length === 1 && /403/.test(r.c) && !/GIZLI/.test(r.c), r.c);
sira = [500, 500, 500, 500, 500]; r = await kv("yaz", "ais.json"); ok("süren arızada vazgeçiyor", r.kod === 1 && gelen.length === 4);
sira = []; r = await kv("yaz", "bos.json"); ok("boş dosya yayına çıkmıyor", r.kod === 1 && gelen.length === 0);
r = await kv("yaz", "ais.json", { CF_ANAHTAR: "" }); ok("kurulmamışsa 3, istek yok", r.kod === 3 && gelen.length === 0);

/* ais.yml'deki yayinla(): gerçek metin çıkarılıp koşuluyor, yaz() sahte */
const yml = readFileSync(".github/workflows/ais.yml", "utf8");
const f = yml.slice(yml.indexOf("          yayinla() {"), yml.indexOf("          while :; do"));
mkdirSync(join(T, "cikti")); writeFileSync(join(T, "cikti/ais.json"), GEMI);
const yayin = (env, yazKod = 0) => calis("bash", ["-e", "-c", `yaz(){ echo ACIK; exit ${yazKod}; }\n${f.replaceAll("ais_kv.mjs", resolve("ais_kv.mjs"))}\nif yayinla; then echo TAMAM; else echo DUSTU; fi`], env, T);
const E = { ACIK_DOSYA: "evet" }, H = { ACIK_DOSYA: "hayir" };
r = await yayin(E); ok("geçişte ikisi de yazılıyor", /kapalı dosya yazıldı/.test(r.c) && /ACIK\s+TAMAM/.test(r.c), r.c);
sira = [403]; r = await yayin(E); ok("geçişte KV arızası turu düşürmüyor, uyarıyor", /::warning::/.test(r.c) && /ACIK\s+TAMAM/.test(r.c), r.c);
r = await yayin({ ...E, KV_KIMLIK: "" }); ok("kurulmadan önce iş eskisi gibi, uyarısız", !/warning/.test(r.c) && /ACIK\s+TAMAM/.test(r.c), r.c);
r = await yayin(E, 1); ok("açık dosya yazılamazsa tur düşüyor", /DUSTU/.test(r.c), r.c);
r = await yayin(H); ok("geçişten sonra açık dosya yazılmıyor", !/ACIK/.test(r.c) && /TAMAM/.test(r.c), r.c);
sira = [403]; r = await yayin(H); ok("geçişten sonra KV arızası turu düşürüyor", !/ACIK/.test(r.c) && /DUSTU/.test(r.c), r.c);
S.close(); console.log(`${gecti} geçti, ${kaldi} kaldı.`); process.exit(kaldi ? 1 : 0);
