/* ==========================================================================
   NexusSub — Web Worker: fetch + parse + DNS + reachability probe
   --------------------------------------------------------------------------
   Factored out of the original inline <script> of mehdirzfx/v2ray-sub
   (Apache 2.0). Logic is preserved verbatim; only the function wrapper
   was removed so this file can be loaded as a standalone Worker via
   `new Worker('worker.js')` instead of a Blob URL.

   Message protocol (main -> worker -> main):
     { id, t:'check', url, fetchUrl, dns, skipHttp }   -> summary(it)
     { id, t:'dns',   url, idxs? }                     -> summary(it)
     { id, t:'list',  url, filter, q, proto, offset, limit } -> { count, rows }
     { id, t:'raws',  url, filter?, q?, proto?, idx? } -> { text }
     { id, t:'tinit', url }                            -> summary(it)
     { id, t:'tstep', url, n }                         -> { tp, tt, done, ...summary }
     { id, t:'drop',  url }                            -> 1

   Browser limits honored:
     - HTTP fetch only (no raw TCP/TLS/ICMP)
     - mode:'no-cors' for opaque reachability probe
     - DNS via Cloudflare DoH (cloudflare-dns.com/dns-query)
   ========================================================================== */

const TIMEOUT = 15000;
const store = new Map(), dns = new Map();
let cache = new Map();

const sleep = ms => new Promise(r => setTimeout(r, ms));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z0-9-]{2,}$/i;
const KNOWN = new Set(['vmess','vless','trojan','ss','ssr','hysteria','hysteria2','tuic','wireguard','socks','socks5','anytls','juicity','snell','mieru','naive']);
const UDP = new Set(['hysteria2','hysteria','tuic','wireguard','juicity']);
const SS_CIPHERS = new Set(['none','table','rc4','rc4-md5','aes-128-cfb','aes-192-cfb','aes-256-cfb','aes-128-ctr','aes-192-ctr','aes-256-ctr','bf-cfb','camellia-128-cfb','camellia-192-cfb','camellia-256-cfb','cast5-cfb','des-cfb','idea-cfb','rc2-cfb','seed-cfb','salsa20','chacha20','chacha20-ietf','chacha20-ietf-poly1305','xchacha20-ietf-poly1305','aes-128-gcm','aes-192-gcm','aes-256-gcm','2022-blake3-aes-128-gcm','2022-blake3-aes-256-gcm','2022-blake3-chacha20-poly1305']);
const NETS = new Set(['tcp','ws','grpc','kcp','quic','http','h2','raw']);

function isIP4(h){const m=h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);return !!m&&m.slice(1).every(x=>+x<=255)}
const isIP6 = h => h.includes(':') && /^[0-9a-f:.]+$/i.test(h);
const isIP = h => isIP4(h) || isIP6(h);
const isPriv4 = h => {const m=h.match(/^(\d+)\.(\d+)\./);if(!m)return false;const a=+m[1],b=+m[2];return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===169&&b===254)||(a===100&&b>=64&&b<=127)||a===0||a===127};
const isPriv6 = h => {const l=String(h).toLowerCase();return l.startsWith('fc')||l.startsWith('fd')||l.startsWith('fe8')||l.startsWith('fe9')||l.startsWith('fea')||l.startsWith('feb')};
const safeDec = s => {try{return decodeURIComponent(s)}catch(e){return s}};

function b64dec(s){
  s = s.replace(/\s+/g,'').replace(/-/g,'+').replace(/_/g,'/');
  while(s.length % 4) s += '=';
  const bin = atob(s);
  try { return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(bin,c=>c.charCodeAt(0))); }
  catch(e){ return bin; }
}

function mk(proto, raw, name, host, port, id){
  const c = { proto, raw, name: name||'', host: String(host||'').replace(/^\[|\]$/g,''), port: parseInt(port,10)||0, issues: [], net: '', sec: '', sni: '', udp: UDP.has(proto) };
  const h = c.host;
  if(!h) c.issues.push('addr_empty');
  else if(/^(localhost|0\.0\.0\.0|127\.|::1$)/i.test(h)) c.issues.push('addr_local');
  else if(isIP4(h)&&isPriv4(h)) c.issues.push('addr_private');
  else if(isIP6(h)&&isPriv6(h)) c.issues.push('addr_private');
  else if(!isIP(h)&&!DOMAIN.test(h)) c.issues.push('addr_bad');
  if(!(c.port>=1&&c.port<=65535)) c.issues.push('port_bad');
  if(proto==='vless'||proto==='vmess'){ if(!id||!UUID.test(id)) c.issues.push('uuid_bad'); }
  else if(['trojan','ss','hysteria2','hysteria','tuic','anytls','snell','mieru','naive','juicity','wireguard'].includes(proto) && !id) c.issues.push('pass_empty');
  return c;
}

function parseLink(raw){
  const m = raw.match(/^([a-z0-9+]+):\/\/(.*)$/is);
  if(!m) return null;
  let proto = m[1].toLowerCase(), body = m[2], name = '';
  if(proto==='hy2') proto='hysteria2';
  if(proto==='wg') proto='wireguard';
  if(proto==='socks') proto='socks5';
  if(proto.startsWith('naive')) proto='naive';
  const hi = body.indexOf('#');
  if(hi>=0){ name = safeDec(body.slice(hi+1)); body = body.slice(0,hi); }
  try{
    if(proto==='vmess'){
      const j = JSON.parse(b64dec(body));
      const c = mk(proto, raw, j.ps||name, j.add, j.port, j.id);
      c.net = j.net||''; c.sec = j.tls||''; c.sni = j.sni||j.host||'';
      c.udp = c.udp || j.net==='kcp' || j.net==='quic';
      if(c.net && !NETS.has(String(c.net).toLowerCase())) c.issues.push('vmess_net');
      return c;
    }
    if(proto==='ssr'){
      const d = b64dec(body.split('?')[0]).split(':');
      const c = mk(proto, raw, name, d[0], d[1], d[5]||'x');
      if(d.length<6) c.issues.push('struct_partial');
      return c;
    }
    if(proto==='ss'){
      let b = body.split('?')[0].split('/')[0], auth, hp;
      if(!b.includes('@')){ const d = b64dec(b); const i = d.lastIndexOf('@'); auth = d.slice(0,i); hp = d.slice(i+1); }
      else{
        const i = b.lastIndexOf('@'); auth = b.slice(0,i); hp = b.slice(i+1);
        if(!auth.includes(':')) try{ auth = b64dec(safeDec(auth)); }catch(e){}
      }
      const hm = hp.match(/^(\[[^\]]+\]|[^:]+):(\d+)$/);
      const hasColon = auth.includes(':');
      const method = hasColon ? auth.slice(0, auth.indexOf(':')) : '';
      const pass = hasColon ? auth.slice(auth.indexOf(':')+1) : '';
      const c = mk(proto, raw, name, hm?hm[1]:'', hm?hm[2]:0, pass);
      if(!method || !SS_CIPHERS.has(method.toLowerCase())) c.issues.push('ss_method');
      return c;
    }
    const g = body.match(/^(?:([^@]*)@)?(\[[^\]]+\]|[^:\/?#]+)(?::(\d+)[^\/?#]*)?/);
    if(!g) return mk(proto, raw, name, '', 0, '');
    const q = new URLSearchParams(body.split('?')[1]||'');
    let id = safeDec(g[1]||'');
    if(!id && proto==='snell') id = q.get('psk')||'';
    if(!id && proto==='wireguard') id = q.get('privatekey')||q.get('private_key')||'';
    const c = mk(proto, raw, name, g[2], g[3], id);
    c.net = q.get('type')||q.get('network')||'';
    c.sec = q.get('security') || (proto==='trojan'||proto==='hysteria2'||proto==='hysteria'||proto==='tuic'||proto==='anytls'||proto==='juicity'||proto==='snell'||proto==='naive' ? 'tls' : '');
    c.sni = q.get('sni')||q.get('peer')||q.get('host')||q.get('servername')||'';
    c.udp = c.udp || c.net==='kcp' || c.net==='quic';
    return c;
  }catch(e){
    const c = mk(proto, raw, name, '', 0, '');
    c.issues = ['struct_bad'];
    return c;
  }
}

function scanLinks(t){
  const out = [];
  for(const m of t.matchAll(/(?<![A-Za-z0-9])(?:vmess|vless|trojan|ssr|ss|wireguard|wg|socks5?|anytls|juicity|hysteria2|hysteria|hy2|tuic|snell|mieru|naive)(?:\+[a-z]+)?:\/\/[^\s"'<>]+/gi)){
    const c = parseLink(m[0].replace(/[,;)\]}]+$/,''));
    if(c) out.push(c);
  }
  return out;
}

function splitTop(s){
  const out = []; let d = 0, q = '', cur = '';
  for(const ch of s){
    if(q){ cur += ch; if(ch===q) q=''; continue; }
    if(ch==='"'||ch==="'"){ q = ch; cur += ch; continue; }
    if('{['.includes(ch)) d++;
    if('}]'.includes(ch)) d--;
    if(ch===','&&!d){ out.push(cur); cur=''; } else cur += ch;
  }
  if(cur.trim()) out.push(cur);
  return out;
}

const unq = s => String(s).trim().replace(/^["']|["']$/g,'');

function objCfg(o, pp, strict){
  let proto = String(o.type||o.protocol||pp||'').toLowerCase();
  if(proto==='shadowsocks') proto='ss';
  if(proto==='hy2') proto='hysteria2';
  if(proto==='wg') proto='wireguard';
  if(proto==='socks') proto='socks5';
  if(strict && !KNOWN.has(proto)) return null;
  const u = o.users && o.users[0];
  const id = o.uuid||o.id||o.password||o.private_key||o.privatekey||o.psk||(u&&(u.uuid||u.id||u.password||u.name))||'';
  const c = mk(proto||'?', JSON.stringify(o), o.name||o.tag||'', o.server||o.address||o.peer||o.host, o.port||o.server_port, id);
  c.net = o.network||o.net||o.transport||'';
  c.sni = o.servername||o.sni||o.peer||o.host||'';
  c.sec = (o.tls===true||o.tls==='true') ? 'tls' : (o.security||'');
  if(proto==='ss' && o.method && !SS_CIPHERS.has(String(o.method).toLowerCase())) c.issues.push('ss_method');
  if(!proto) c.issues.push('proto_unknown');
  return c;
}

function parseClash(t){
  const objs = []; let cur = null, ind = -1, inP = false;
  for(const line of t.split('\n')){
    if(/^\s*proxies\s*:/.test(line)){ inP = true; continue; }
    if(!inP) continue;
    if(/^\S/.test(line) && !/^[-#]/.test(line)) break;
    let m;
    if((m=line.match(/^\s*-\s*\{(.*)\}\s*$/))){
      cur = null;
      const o = {};
      splitTop(m[1]).forEach(p=>{const i=p.indexOf(':');if(i>0)o[unq(p.slice(0,i))]=unq(p.slice(i+1))});
      objs.push(o);
    }
    else if((m=line.match(/^(\s*)-\s+([\w-]+)\s*:\s*(.*)$/))){ cur = {}; ind = m[1].length+2; cur[m[2]] = unq(m[3]); objs.push(cur); }
    else if(cur && (m=line.match(/^(\s+)([\w-]+)\s*:\s*(.*)$/)) && m[1].length===ind) cur[m[2]] = unq(m[3]);
  }
  return objs.map(o=>objCfg(o,'',false)).filter(Boolean);
}

function walk(o, pp, out){
  if(Array.isArray(o)){ o.forEach(x=>walk(x,pp,out)); return; }
  if(o && typeof o==='object'){
    if((o.server||o.address||o.peer||o.host) && (o.port||o.server_port)){
      const c = objCfg(o, pp, true);
      if(c) out.push(c);
    }
    const p = o.protocol||o.type||pp;
    for(const k in o) walk(o[k], p, out);
  }
}

function extract(text, depth=0){
  const t = text.replace(/^\uFEFF/,'').trim();
  if(!t) return { kind:'empty', configs:[] };
  if(/^<(!doctype|html|\?xml)/i.test(t) || /<html[\s>]/i.test(t.slice(0,600))) return { kind:'html', configs:[] };
  let c = scanLinks(t);
  if(c.length) return { kind:'plain', configs:c };
  if(/^[\[{]/.test(t)){
    try{
      const out = [];
      walk(JSON.parse(t), '', out);
      return { kind:'json', configs:out };
    }catch(e){}
  }
  if(/^\s*proxies\s*:/m.test(t)) return { kind:'clash', configs:parseClash(t) };
  if(depth < 2){
    const z = t.replace(/\s+/g,'');
    if(z.length >= 16 && /^[A-Za-z0-9+/=_-]+$/.test(z)){
      try{
        const r = extract(b64dec(z), depth+1);
        if(r.kind==='html') return r;
        if(r.configs.length) return { ...r, kind:'base64' };
      }catch(e){}
    }
  }
  return { kind:'unknown', configs:[] };
}

const pc = new Map();

async function once(h, p){
  const t0 = performance.now();
  const tryPath = async (path, ms) => {
    const ac = new AbortController(), t = setTimeout(()=>ac.abort(), ms);
    try{ await fetch(`https://${h.includes(':')?'['+h+']':h}:${p}${path}`, { mode:'no-cors', cache:'no-store', signal:ac.signal }); }
    catch(e){ clearTimeout(t); if(e.name==='TimeoutError'||e.name==='AbortError') return { ms:null, why:'timeout' }; return { ms:null, why:'network' }; }
    clearTimeout(t);
    return { ms: Math.round(performance.now()-t0), why:'ok' };
  };
  let r = await tryPath('/generate_204', 4500);
  if(r.ms==null && r.why==='timeout') r = await tryPath('/', 3000);
  return r;
}

function pingHP(h, p){
  const k = h+':'+p;
  if(!pc.has(k)) pc.set(k, (async()=>{
    const a = await once(h, p);
    if(a.ms == null){
      if(!isIP(h)){
        const st = dns.get(h);
        if(st!=='ok' && st!=='ip' && st!=='pending' && st!=='bad'){ await resolveHost(h); }
        const after = dns.get(h);
        if(after==='bad')   return { ms:null, why:'dns' };
        if(after==='err')   return { ms:null, why:'network' };
      }
      return a;
    }
    const b = await once(h, p);
    return { ms: Math.round(Math.min(a.ms, b.ms==null ? a.ms : b.ms)), why:'ok' };
  })());
  return pc.get(k);
}

const isValid = c => !c.issues.length && dns.get(c.host) !== 'bad';
const stOf = c => !isValid(c) ? 'dead' : c.live ? (c.live.s==='ok' ? 'alive' : c.live.s==='dead' ? 'dead' : 'none') : 'none';
const rk = c => { const s = stOf(c); return s==='alive' ? c.live.ms : s==='none' ? 1e5 : 2e5; };

function grade(it){
  const t = it.configs.length;
  if(!t){
    if(it.kind==='html'){ it.status = 'invalid'; it.note = 'html'; }
    else if(it.kind==='unknown'){ it.status = 'invalid'; it.note = 'unknown'; }
    else{ it.status = 'empty'; it.note = ''; }
    return;
  }
  const v = it.configs.filter(isValid).length;
  if(!v){ it.status = 'invalid'; it.note = 'allbad'; }
  else if(v/t < 0.5){ it.status = 'weak'; it.note = 'bad:'+(t-v); }
  else{ it.status = 'alive'; it.note = t-v ? 'bad:'+(t-v) : ''; }
}

function summary(it){
  const protos = {}; let v = 0;
  const S = { alive:0, dead:0, none:0 };
  for(const c of it.configs){
    protos[c.proto] = (protos[c.proto]||0)+1;
    if(isValid(c)) v++;
    S[stOf(c)]++;
  }
  return {
    status: it.status, note: it.note, ms: it.ms, kind: it.kind,
    total: it.configs.length, valid: v, protos,
    alive: S.alive, dead: S.dead, none: S.none
  };
}

let act = 0;
const waitQ = [];
async function lim(fn){
  if(act >= 10) await new Promise(r=>waitQ.push(r));
  act++;
  try{ return await fn(); }
  finally{ act--; const n = waitQ.shift(); if(n) n(); }
}

async function resolveHost(h){
  if(isIP(h)){ dns.set(h, 'ip'); return; }
  const c = dns.get(h);
  if(c && c!=='pending' && c!=='err') return;
  dns.set(h, 'pending');
  try{
    for(const t of ['A','AAAA']){
      const r = await lim(()=>fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(h)}&type=${t}`, { headers:{ accept:'application/dns-json' }, signal: AbortSignal.timeout(8000) }));
      const j = await r.json();
      if(j.Status === 3){ dns.set(h, 'bad'); return; }
      if(j.Status !== 0) throw 0;
      if((j.Answer||[]).some(a=>a.type===1||a.type===28)){ dns.set(h, 'ok'); return; }
    }
    dns.set(h, 'bad');
  }catch(e){ dns.set(h, 'err'); }
}

async function dnsRun(it, idxs){
  const cs = (idxs || it.configs.map((_,i)=>i)).map(i=>it.configs[i]).filter(Boolean);
  const hosts = [...new Set(cs.map(c=>c.host).filter(Boolean))];
  hosts.forEach(h=>{ if(!isIP(h)) dns.set(h, 'pending'); });
  cache = new Map();
  const q = [...hosts];
  await Promise.all(Array.from({ length: Math.min(6, q.length) }, async()=>{
    while(q.length){
      const h = q.shift();
      dns.delete(h);
      dns.set(h, 'pending');
      await resolveHost(h);
      cache = new Map();
    }
  }));
  if(it.configs.length) grade(it);
  cache = new Map();
}

async function check(m){
  const it = { status:'pending', note:'', ms:null, kind:'', configs:[] };
  store.set(m.url, it);
  cache = new Map();
  if(m.skipHttp && m.url.startsWith('http://')){ it.status='skip'; it.note='HTTP'; return summary(it); }
  const t0 = performance.now();
  let last = '';
  for(let a=0; a<2; a++){
    try{
      const r = await fetch(m.fetchUrl, { cache:'no-store', signal: AbortSignal.timeout(TIMEOUT) });
      it.ms = Math.round(performance.now()-t0);
      if(r.status >= 500 || r.status === 429){ last = 'HTTP '+r.status; await sleep(700); continue; }
      if(!r.ok){ it.status = 'dead'; it.note = 'HTTP '+r.status; return summary(it); }
      const x = extract(await r.text());
      const seen = new Set();
      it.kind = x.kind;
      it.configs = x.configs.filter(c=>!seen.has(c.raw) && seen.add(c.raw));
      grade(it);
      if(m.dns && it.configs.length) await dnsRun(it);
      return summary(it);
    }catch(e){
      last = e.name==='TimeoutError' ? 'timeout' : 'network';
      if(last === 'network'){
        try{
          await fetch(m.fetchUrl, { mode:'no-cors', cache:'no-store', signal: AbortSignal.timeout(TIMEOUT) });
          it.status = 'opaque'; it.note = 'CORS';
          it.ms = Math.round(performance.now()-t0);
          return summary(it);
        }catch(e2){}
      }
    }
  }
  it.status = 'dead';
  it.note = last;
  it.ms = null;
  return summary(it);
}

function filt(m){
  const it = store.get(m.url);
  if(!it) return [];
  const key = m.url+'|'+m.filter+'|'+(m.q||'')+'|'+(m.proto||'');
  let a = cache.get(key);
  if(a) return a;
  const q = (m.q||'').toLowerCase();
  a = [];
  it.configs.forEach((c, i)=>{
    if(m.proto && c.proto !== m.proto) return;
    if(m.filter && m.filter !== 'all' && stOf(c) !== m.filter) return;
    if(q && !(c.name+' '+c.host).toLowerCase().includes(q)) return;
    a.push(i);
  });
  if(it.tq) a.sort((x, y)=>rk(it.configs[x])-rk(it.configs[y]));
  cache.set(key, a);
  return a;
}

async function handle(m){
  if(m.t === 'check') return check(m);
  if(m.t === 'dns'){ const it = store.get(m.url); if(!it) return null; await dnsRun(it, m.idxs); return summary(it); }
  if(m.t === 'list'){
    const it = store.get(m.url);
    if(!it) return { count:0, rows:[] };
    const a = filt(m);
    return {
      count: a.length,
      rows: a.slice(m.offset, m.offset+m.limit).map(i=>{
        const c = it.configs[i];
        return { i, proto: c.proto, name: c.name, host: c.host, port: c.port, net: c.net, sec: c.sec, issues: c.issues, d: dns.get(c.host)||'', bad: !isValid(c), st: stOf(c), l: c.live||null };
      })
    };
  }
  if(m.t === 'raws'){
    const it = store.get(m.url);
    if(!it) return { text:'' };
    if(m.idx != null) return { text: it.configs[m.idx].raw };
    return { text: filt(m).map(i=>it.configs[i].raw).join('\n') };
  }
  if(m.t === 'tinit'){
    pc.clear();
    const it = store.get(m.url);
    if(!it) return {};
    it.tq = []; it.tp = 0;
    it.configs.forEach((c, i)=>{ c.live = null; if(isValid(c)) it.tq.push(i); });
    cache = new Map();
    return summary(it);
  }
  if(m.t === 'tstep'){
    const it = store.get(m.url);
    if(!it || !it.tq) return { err:1 };
    const ids = it.tq.slice(it.tp, it.tp+m.n);
    it.tp += ids.length;
    if(ids.length){
      await Promise.all(ids.map(async i=>{
        const c = it.configs[i], r = await pingHP(c.host, c.port);
        if(c.udp) c.live = { s:'udp', tcp:r };
        else c.live = r.ms==null ? { s:'dead', why:r.why||'other' } : { s:'ok', ms:r.ms };
      }));
      cache = new Map();
    }
    return { tp: it.tp, tt: it.tq.length, done: it.tp >= it.tq.length, ...summary(it) };
  }
  if(m.t === 'drop'){ store.delete(m.url); cache = new Map(); return 1; }
}

onmessage = async e => {
  const m = e.data;
  let r;
  try{
    r = await handle(m);
  }catch(err){
    r = m.t === 'check'
      ? { status:'dead', note:'error', ms:null, kind:'', total:0, valid:0, protos:{} }
      : null;
  }
  postMessage({ id: m.id, r });
};
