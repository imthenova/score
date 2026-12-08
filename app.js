/* 斗地主记分 —— 从安卓版 (app.ddz.scorer 1.0) 移植到 Mac/浏览器。
 * 算分、战绩、总历史逻辑与安卓版一致；改动只在：
 *  - 去掉 AndroidStore 文件备份，改为「复制备份 / 粘贴恢复」(文字) 和「导出 / 导入文件」
 *  - iPhone 版:战绩只存在手机本地,代码里不带任何战绩和玩家名;旧战绩用「粘贴恢复」导入
 *  - 安卓返回键取消确认 → Esc 键
 *  - navigator.vibrate 在电脑上本来就不存在，保留不影响 */

/* ================= 常量与状态 ================= */
var LS = 'ddz-state-v2';
var PIPS = ['♠', '♥', '♣'];
var SUP = ['⁰','¹','²','³','⁴','⁵','⁶','⁷','⁸','⁹'];
var MAX_BOMB_CAP = 12;

var MAX_ARCHIVE = 200;

function fresh(){
  return { v:3, names:['玩家1','玩家2','我'],
           rounds:[], landlord:null, base:1, maxBombs:5,
           archive:[] };   /* 每次「清空重来」把那一场存进来，清空上面不动这里 */
}
var D = fresh();
var ui = { bombs:0, spring:false };
var storageOK = true;
var resetArmed = false;
var wipeArmed = false;

/* ================= 存储 =================
   localStorage 存在浏览器里。安卓版还会另存一份到 App 私有目录；
   Mac 上没有这个，改成「导出备份 / 导入备份」两个按钮，自己存 JSON 文件。
   清浏览器数据会把 localStorage 一起清掉，所以隔一阵导出一份。 */

function validState(o){
  return !!(o && Array.isArray(o.rounds) && Array.isArray(o.names));
}

function load(){
  var raw = null;
  try {
    raw = localStorage.getItem(LS);
    localStorage.setItem(LS + '_probe', '1');
    localStorage.removeItem(LS + '_probe');
  } catch(e){ storageOK = false; }

  if (raw) {
    try {
      var o = JSON.parse(raw);
      if (validState(o)) D = o;
    } catch(e){}
  }
  normalize();
}

function exportBackup(){
  var json = JSON.stringify(D, null, 2);
  var d = new Date();
  var name = '斗地主战绩-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '.json';
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type:'application/json' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

/* 用备份文字替换全部数据。返回错误信息;成功或用户取消返回 null/'cancel'。 */
function applyBackup(text){
  var o;
  try { o = JSON.parse(String(text).trim()); } catch(e){ return '这不是有效的战绩备份'; }
  if (!validState(o)) return '这不是有效的战绩备份';
  var n = o.rounds.length, h = Array.isArray(o.archive) ? o.archive.length : 0;
  if (!confirm('用备份替换当前所有数据？\n备份里：本场 ' + n + ' 局，总历史 ' + h + ' 场。\n当前数据会被覆盖，建议先复制一份备份。')) return 'cancel';
  D = o; normalize();
  ui.bombs = 0; ui.spring = false;
  save(); render();
  return null;
}

function importBackup(file){
  var rd = new FileReader();
  rd.onload = function(){
    var err = applyBackup(rd.result);
    if (err && err !== 'cancel') alert(err);
  };
  rd.readAsText(file);
}

/* 复制备份:整份数据变成一行文字放进剪贴板,存到备忘录/微信即可 */
function copyBackup(){
  var json = JSON.stringify(D);
  var done = function(){ alert('备份已复制（本场 ' + D.rounds.length + ' 局，总历史 ' + D.archive.length + ' 场）。\n粘贴到备忘录保存。'); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(json).then(done, function(){ fallbackCopy(json) && done(); });
  } else if (fallbackCopy(json)) done();
}
function fallbackCopy(text){
  var ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', '');
  ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  var ok = false;
  try { ok = document.execCommand('copy'); } catch(e){}
  ta.remove();
  if (!ok) alert('复制失败,请用「导出文件」');
  return ok;
}

function clampInt(n, lo, hi, dflt){
  n = parseInt(n, 10);
  if (!isFinite(n)) return dflt;
  return n < lo ? lo : (n > hi ? hi : n);
}

function normalize(){
  var f = fresh();
  if (!Array.isArray(D.names) || D.names.length !== 3) D.names = f.names.slice();
  for (var i = 0; i < 3; i++){
    if (typeof D.names[i] !== 'string' || !D.names[i].trim()) D.names[i] = '玩家' + (i+1);
    D.names[i] = D.names[i].slice(0, 6);
  }
  if (!Array.isArray(D.rounds)) D.rounds = [];
  D.rounds = D.rounds.filter(function(r){
    return r && (r.l === 0 || r.l === 1 || r.l === 2) && (r.w === 'l' || r.w === 'f');
  }).map(function(r){
    return { l:r.l, w:r.w,
             b:clampInt(r.b, 1, 3, 1),
             k:clampInt(r.k, 0, MAX_BOMB_CAP, 0),
             sp:!!r.sp };
  });
  if (D.landlord !== 0 && D.landlord !== 1 && D.landlord !== 2) D.landlord = null;
  D.base = clampInt(D.base, 1, 3, 1);
  D.maxBombs = clampInt(D.maxBombs, 5, MAX_BOMB_CAP, 5);

  if (!Array.isArray(D.archive)) D.archive = [];
  D.archive = D.archive.filter(function(a){
    return a && Array.isArray(a.names) && a.names.length === 3
             && Array.isArray(a.totals) && a.totals.length === 3;
  }).map(function(a){
    return { t: typeof a.t === 'string' ? a.t : '',
             n: clampInt(a.n, 0, 99999, 0),
             names: a.names.map(function(x){ return String(x).slice(0, 6); }),
             totals: a.totals.map(function(x){ x = parseInt(x, 10); return isFinite(x) ? x : 0; }) };
  }).slice(-MAX_ARCHIVE);

  D.v = 3;
}

function save(){
  var json;
  try { json = JSON.stringify(D); } catch(e){ return; }
  var ok = false;
  try { localStorage.setItem(LS, json); ok = true; } catch(e){}
  if (!ok && storageOK) { storageOK = false; renderWarn(); }
}

/* ================= 算分 =================
   倍数 = 底分 x 2^(炸弹数 + 春天)    1 炸翻一倍，春天等于再多算一炸
   地主赢：地主 +2x倍数，两个农民各 -倍数
   农民赢：地主 -2x倍数，两个农民各 +倍数    三家永远零和            */
function multOf(base, bombs, spring){
  return base * Math.pow(2, bombs + (spring ? 1 : 0));
}
function curMult(){ return multOf(D.base, ui.bombs, ui.spring); }

function deltasOf(r){
  var m = multOf(r.b, r.k, r.sp);
  var sign = (r.w === 'l') ? 1 : -1;
  return [0,1,2].map(function(i){ return i === r.l ? 2*m*sign : -m*sign; });
}
function totals(){
  var t = [0,0,0];
  for (var i = 0; i < D.rounds.length; i++){
    var d = deltasOf(D.rounds[i]);
    for (var j = 0; j < 3; j++) t[j] += d[j];
  }
  return t;
}
function winsOf(){
  var w = [0,0,0];
  D.rounds.forEach(function(r){
    var lordWon = (r.w === 'l');
    for (var i = 0; i < 3; i++) if ((i === r.l) === lordWon) w[i]++;
  });
  return w;
}
function fmt(n){ return n > 0 ? '+' + n : String(n); }
function sup(n){
  n = String(n);
  var s = '';
  for (var i = 0; i < n.length; i++) s += SUP[+n[i]];
  return s;
}
function pad2(n){ n = String(n); return n.length < 2 ? '0' + n : n; }

/* 跨场累计：已归档的每一场 + 当前这场。按名字归并，改了名就算另一个人。 */
function lifetime(){
  var map = {}, order = [];
  function seed(nm){ if (!(nm in map)) { map[nm] = 0; order.push(nm); } }

  D.names.forEach(seed);                 /* 先放当前三家，显示顺序跟牌一致 */
  var t = totals();
  D.names.forEach(function(nm, i){ map[nm] += t[i]; });
  var n = D.rounds.length;

  D.archive.forEach(function(a){
    n += a.n;
    a.names.forEach(function(nm, i){ seed(nm); map[nm] += a.totals[i]; });
  });
  return { rounds:n, order:order, map:map };
}

function shortDate(iso){
  var d = new Date(iso);
  if (!iso || isNaN(d.getTime())) return '——';
  return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
       + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/* ================= DOM 小工具 ================= */
function el(tag, cls, txt){
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
}
function $(id){ return document.getElementById(id); }
function buzz(ms){ try { if (navigator.vibrate) navigator.vibrate(ms); } catch(e){} }

/* ================= 渲染 ================= */
function renderWarn(){
  var box = $('warnbox');
  box.textContent = '';
  if (!storageOK){
    box.appendChild(el('div','warn','存储不可用，战绩只在当前页面有效，关掉就没了。'));
  }
}

function renderHand(){
  var hand = $('hand');
  hand.textContent = '';
  var t = totals(), w = winsOf(), n = D.rounds.length;

  D.names.forEach(function(nm, i){
    var b = el('button', 'seat' + (D.landlord === i ? ' is-landlord' : ''));
    b.setAttribute('aria-pressed', D.landlord === i);
    b.appendChild(el('span','crown','地　主'));

    var face = el('div','face');

    var topRow = el('div');
    topRow.appendChild(el('span', 'pip' + (i === 1 ? ' red' : ''), PIPS[i]));
    face.appendChild(topRow);

    var cls = t[i] > 0 ? 'pos' : (t[i] < 0 ? 'neg' : 'zero');
    face.appendChild(el('div','score ' + cls, (t[i] > 0 ? '+' : '') + t[i]));

    var bot = el('div');
    var inp = el('input','name');
    inp.value = nm;                       /* 用属性赋值，名字里带 < " 也安全 */
    inp.maxLength = 6;
    inp.setAttribute('aria-label', '第' + (i+1) + '位玩家的名字');
    inp.onclick = function(e){ e.stopPropagation(); };
    inp.onchange = function(e){
      D.names[i] = (e.target.value.trim() || ('玩家' + (i+1))).slice(0, 6);
      save(); render();
    };
    bot.appendChild(inp);
    bot.appendChild(el('div','wl', n ? (w[i] + '胜 ' + (n - w[i]) + '负') : ' '));
    face.appendChild(bot);

    var pop = el('span','pop');
    pop.id = 'pop' + i;
    face.appendChild(pop);

    b.appendChild(face);
    b.onclick = function(){
      D.landlord = (D.landlord === i ? null : i);
      buzz(8); save(); render();
    };
    hand.appendChild(b);
  });
}

function renderChips(){
  var bc = $('baseChips');
  bc.textContent = '';
  [1,2,3].forEach(function(v){
    var c = el('button', 'chip' + (D.base === v ? ' on' : ''), String(v));
    c.setAttribute('aria-label', v + ' 分底');
    c.onclick = function(){ D.base = v; buzz(8); save(); render(); };
    bc.appendChild(c);
  });

  var kc = $('bombChips');
  kc.textContent = '';
  for (var k = 0; k <= D.maxBombs; k++){
    (function(k){
      var c = el('button', 'chip' + (ui.bombs === k ? ' on' : ''), String(k));
      c.setAttribute('aria-label', k === 0 ? '没有炸弹' : (k + ' 个炸弹'));
      c.onclick = function(){ ui.bombs = k; buzz(8); render(); };
      kc.appendChild(c);
    })(k);
  }
  if (D.maxBombs < MAX_BOMB_CAP){
    var plus = el('button','chip plus','+');
    plus.setAttribute('aria-label','多加一档炸弹');
    plus.onclick = function(){ D.maxBombs++; buzz(8); save(); render(); };
    kc.appendChild(plus);
  }

  var sp = $('btnSpring');
  sp.className = 'spring' + (ui.spring ? ' on' : '');
  sp.setAttribute('aria-pressed', ui.spring);
}

function renderCalc(){
  var pow = ui.bombs + (ui.spring ? 1 : 0);
  var m = curMult();
  $('multVal').textContent = m;

  var bits = [D.base + ' 分底'];
  if (ui.bombs) bits.push(ui.bombs + ' 炸');
  if (ui.spring) bits.push('春天');
  var expr = bits.join(' · ');
  if (pow) expr += '   ' + D.base + '×2' + sup(pow);
  $('multExpr').textContent = expr;

  $('sLord').textContent = '+' + (2*m) + ' / −' + m + ' −' + m;
  $('sFarm').textContent = '−' + (2*m) + ' / +' + m + ' +' + m;
}

function renderLedger(){
  var list = $('rounds');
  list.textContent = '';
  if (!D.rounds.length){
    list.appendChild(el('li','empty','还没开打。选地主，定底分和炸弹，打完点一下谁赢了。'));
    return;
  }
  for (var k = D.rounds.length - 1; k >= 0; k--){
    (function(idx){
      var r = D.rounds[idx];
      var d = deltasOf(r);
      var m = multOf(r.b, r.k, r.sp);
      var pow = r.k + (r.sp ? 1 : 0);

      var li = el('li');
      li.appendChild(el('span','no', pad2(idx + 1)));

      var body = el('span','body');

      var top = el('span','top');
      top.appendChild(el('b', null, D.names[r.l]));
      top.appendChild(document.createTextNode(
        ' 坐庄 · ' + (r.w === 'l' ? '地主赢' : '农民赢') + ' ' + m + ' 分'));
      body.appendChild(top);

      /* 没炸也没春天时这行只会重复上面的分数，就不渲染了 */
      if (pow){
        var bits = [r.b + ' 分底'];
        if (r.k) bits.push(r.k + ' 炸');
        if (r.sp) bits.push('春天');
        body.appendChild(el('span','sub',
          bits.join(' · ') + '   ' + r.b + '×2' + sup(pow) + '=' + m));
      }

      var dl = el('span','deltas');
      for (var i = 0; i < 3; i++){
        var s = el('span');
        s.appendChild(document.createTextNode(D.names[i] + ' '));
        s.appendChild(el('u', null, fmt(d[i])));
        dl.appendChild(s);
      }
      body.appendChild(dl);

      li.appendChild(body);
      list.appendChild(li);
    })(k);
  }
}

function renderHist(){
  var lt = lifetime();

  var sum = $('histSum');
  sum.textContent = '';
  sum.appendChild(el('em', null, '累计 ' + lt.rounds + ' 局'));
  lt.order.forEach(function(nm){
    sum.appendChild(el('span', null, nm + ' ' + fmt(lt.map[nm])));
  });

  var list = $('histList');
  list.textContent = '';
  if (!D.archive.length){
    list.appendChild(el('div','none','清空重来时，那一场会存到这里。'));
  } else {
    for (var k = D.archive.length - 1; k >= 0; k--){
      var a = D.archive[k];
      var row = el('div','hrow');
      /* U+2007 figure space：数字宽的空格，HTML 不会把它折叠掉，
         用来把 6局 / 14局 补齐成一样宽，后面的名字才对得上。 */
      row.appendChild(el('span','d',
        shortDate(a.t) + '  ' + (a.n < 10 ? ' ' : '') + a.n + '局'));
      var v = el('span','v');
      a.names.forEach(function(nm, i){
        v.appendChild(el('span', null, nm + ' ' + fmt(a.totals[i])));
      });
      row.appendChild(v);
      list.appendChild(row);
    }
  }

  var w = $('wipe');
  w.style.display = D.archive.length ? 'block' : 'none';
}

function renderFoot(){
  $('roundNo').textContent = D.rounds.length;
  var ready = D.landlord !== null;
  $('btnLord').disabled = !ready;
  $('btnFarm').disabled = !ready;
  $('hint').textContent = ready ? '' : '先点一张牌，选出这局的地主';
}

function render(){
  renderWarn();
  renderHand();
  renderChips();
  renderCalc();
  renderLedger();
  renderHist();
  renderFoot();
}

/* ================= 记一局 ================= */
function record(w){
  if (D.landlord === null) return;
  var r = { l:D.landlord, w:w, b:D.base, k:ui.bombs, sp:ui.spring };
  var d = deltasOf(r);
  D.rounds.push(r);
  ui.bombs = 0;          /* 炸弹和春天是每局的事，记完归零；底分留着 */
  ui.spring = false;
  save();
  buzz(18);
  render();
  d.forEach(function(v, i){
    var p = $('pop' + i);
    if (!p) return;
    p.textContent = fmt(v);
    p.style.color = v > 0 ? 'var(--red)' : 'var(--ink)';
    p.classList.remove('go');
    void p.offsetWidth;
    p.classList.add('go');
  });
}

function disarmReset(){
  if (!resetArmed) return false;
  resetArmed = false;
  var b = $('reset');
  b.classList.remove('armed');
  b.textContent = '清空重来';
  return true;
}
function disarmWipe(){
  if (!wipeArmed) return false;
  wipeArmed = false;
  var b = $('wipe');
  b.classList.remove('armed');
  b.textContent = '清空总历史';
  return true;
}

$('btnSpring').onclick = function(){ ui.spring = !ui.spring; buzz(8); render(); };
$('btnLord').onclick = function(){ record('l'); };
$('btnFarm').onclick = function(){ record('f'); };

$('undo').onclick = function(){
  if (!D.rounds.length){ $('hint').textContent = '没有可撤销的记录'; return; }
  D.rounds.pop(); buzz(12); save(); render();
};

$('reset').onclick = function(e){
  var b = e.currentTarget;
  if (!resetArmed){
    resetArmed = true;
    b.classList.add('armed');
    b.textContent = '确认清空？';
    setTimeout(function(){ disarmReset(); }, 4000);
    return;
  }
  disarmReset();
  /* 清空前先把这一场归档到总历史，所以清空不会真的丢东西 */
  if (D.rounds.length){
    D.archive.push({
      t: new Date().toISOString(),
      n: D.rounds.length,
      names: D.names.slice(),
      totals: totals()
    });
    if (D.archive.length > MAX_ARCHIVE) D.archive = D.archive.slice(-MAX_ARCHIVE);
  }
  D.rounds = []; D.landlord = null;
  ui.bombs = 0; ui.spring = false;
  buzz(20); save(); render();
};

$('wipe').onclick = function(e){
  var b = e.currentTarget;
  if (!wipeArmed){
    wipeArmed = true;
    b.classList.add('armed');
    b.textContent = '确认清空总历史？';
    setTimeout(function(){ disarmWipe(); }, 4000);
    return;
  }
  disarmWipe();
  D.archive = [];
  buzz(20); save(); render();
};

$('exportBtn').onclick = exportBackup;
$('copyBtn').onclick = copyBackup;
$('pasteBtn').onclick = function(){
  $('pasteText').value = ''; $('pasteMsg').textContent = '';
  $('pasteSheet').hidden = false;
};
$('pasteCancel').onclick = function(){ $('pasteSheet').hidden = true; };
$('pasteOk').onclick = function(){
  var t = $('pasteText').value;
  if (!t.trim()) { $('pasteMsg').textContent = '先把备份文字粘贴进来'; return; }
  var err = applyBackup(t);
  if (err === 'cancel') return;
  if (err) { $('pasteMsg').textContent = err; return; }
  $('pasteSheet').hidden = true;
};
$('importBtn').onclick = function(){ $('importFile').click(); };
$('importFile').onchange = function(e){
  var f = e.target.files && e.target.files[0];
  if (f) importBackup(f);
  e.target.value = '';
};

/* Esc：取消「确认清空？」状态（代替安卓的返回键） */
document.addEventListener('keydown', function(e){
  if (e.key === 'Escape'){ disarmReset(); disarmWipe(); }
});

/* 离线缓存(见 sw.js):装到主屏幕后没网也能用 */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function(){});
/* 请浏览器别自动清掉本地数据(战绩就存在这里) */
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function(){});

load();
render();
