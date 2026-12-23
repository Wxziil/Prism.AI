import {Wllama} from './wllama/index.js';

const $ = id => document.getElementById(id);
const [log,q,send,status,side,set,list,find,model,lang,temp,max,file] =
  ['log','q','send','status','side','set','list','find','model','lang','temp','max','file'].map($);
const attachWrap = $('attach-wrap');

/* ============ КОНСТАНТЫ ============ */
const HF = 'https://huggingface.co/Qwen/';
const M = [
  ['Qwen 2.5 0.5B · ~400 MB', HF+'Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf', 400, 900],
  ['Qwen 2.5 1.5B · ~1.1 GB', HF+'Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf', 1100, 2200]
];

const T = {
  ru: ['Загрузить модель','Очистить историю','Сообщение','Поиск','Модель не загружена — откройте ⚙','Скачать модель?','Свободно ОЗУ / диска, МБ','Загрузка','Готово, работает офлайн','Новый чат','Ошибка'],
  uk: ['Завантажити модель','Очистити історію','Повідомлення','Пошук','Модель не завантажена — відкрийте ⚙','Завантажити модель?','Вільно ОЗП / диска, МБ','Завантаження','Готово, працює офлайн','Новий чат','Помилка'],
  en: ['Load model','Clear history','Message','Search','Model not loaded — open ⚙','Download model?','Free RAM / disk, MB','Loading','Ready, works offline','New chat','Error']
};

const ATTACH_L = {
  ru: ['Камера','Фото','Файлы','Проект'],
  uk: ['Камера','Фото','Файли','Проєкт'],
  en: ['Camera','Photo','Files','Project']
};

const L = {
  ru: ['Настройки','Жидкое стекло','Плотность','Размытие','Преломление','Затемнение сверху','Тёмная тема','Язык','Температура','Длина ответа'],
  uk: ['Налаштування','Рідке скло','Щільність','Розмиття','Заломлення','Затемнення зверху','Темна тема','Мова','Температура','Довжина відповіді'],
  en: ['Settings','Liquid glass','Tint','Blur','Refraction','Top dimming','Dark theme','Language','Temperature','Reply length']
};

const S = Object.assign({
  lang: 'ru', temp: 0.7, max: 512, dark: true, model: 0,
  gmode: CSS.supports('backdrop-filter','blur(1px)') && !(navigator.deviceMemory <= 2) ? 'real' : 'sim',
  clear: 40, gblur: 12, bend: 40, dim: 90
}, JSON.parse(localStorage.s || '{}'));

const t = i => T[S.lang][i];
const save = () => localStorage.s = JSON.stringify(S);

/* ============ NATIVE ДЕТЕКЦИЯ ============ */
const HAS_NATIVE = typeof Native !== 'undefined'
  && typeof Native.llamaGenerate === 'function'
  && typeof Native.llamaLoad === 'function';

let nativeLoaded = false;

/* ============ STATE ============ */
let db, chats = [], cur, llm, busy, ctl, editAt = null, attach = '';
let pendingImage = null;
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = () => db.transaction('c', 'readwrite').objectStore('c');
const fresh = () => ({ id: Date.now(), title: t(9), msgs: [] });

const ico = d => `<svg class="i" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const COPY = ico('M9 9h10v11H9zM5 15V4h10');
const EDIT = ico('M4 20l1-4L16 5l3 3L8 19z');
const DEL  = ico('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13');

/* ============ LIQUID GLASS ============ */
const lenses = [...document.querySelectorAll('header .glass, footer.glass')].map((el, i) => {
  document.body.insertAdjacentHTML('beforeend',
    `<svg width="0" height="0" style="position:absolute"><filter id="lens${i}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage result="m" preserveAspectRatio="none"/><feGaussianBlur in="SourceGraphic" result="b"/><feDisplacementMap in="b" in2="m" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`);
  const f = $('lens' + i), img = f.firstChild;
  new ResizeObserver(() => {
    const w = el.offsetWidth, h = el.offsetHeight;
    if (!w || !h) return;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d'), d = g.createImageData(w, h);
    const r = Math.min(h/2, 27), B = 18;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + .5 - w/2, py = y + .5 - h/2;
      const qx = Math.abs(px) - w/2 + r, qy = Math.abs(py) - h/2 + r;
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
      const l = Math.hypot(ox, oy);
      const inside = r - l - Math.min(Math.max(qx, qy), 0);
      const k = Math.max(0, 1 - inside / B) ** 2;
      const nx = l ? ox/l : +(qx > qy), ny = l ? oy/l : +(qy >= qx);
      const p = (y*w + x) * 4;
      d.data.set([128 - Math.sign(px)*nx*k*127, 128 - Math.sign(py)*ny*k*127, 128, 255], p);
    }
    g.putImageData(d, 0, 0);
    img.setAttribute('width', w); img.setAttribute('height', h);
    img.setAttribute('href', c.toDataURL());
  }).observe(el);
  return [el, f];
});

function look() {
  const b = document.body, st = b.style;
  b.className = (S.dark ? 'dark' : '') + ({real:'', sim:' sim', off:' solid'})[S.gmode];
  st.setProperty('--a', .15 + S.clear * .0085);
  st.setProperty('--blur', S.gblur + 'px');
  st.setProperty('--scrim', S.dim / 100);
  for (const [el, f] of lenses) {
    f.lastChild.setAttribute('scale', S.bend);
    f.children[1].setAttribute('stdDeviation', S.gblur);
    el.style.backdropFilter = S.gmode == 'real' ? `url(#${f.id}) saturate(180%)` : '';
  }
  window.Native?.theme?.(S.dark);
}

/* ============ MARKDOWN ============ */
const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const md = s => s.split('```').map((p, i) => i % 2
  ? `<pre><button data-code>⧉</button><code>${esc(p.replace(/^[\w+#-]*\n/, ''))}</code></pre>`
  : esc(p.trim())
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/^#{1,6} (.*)$/gm, '<b>$1</b>')
      .replace(/^[*-] /gm, '• ')
).join('');

const show = m => {
  if (!m.content && !m.image) return '<span class="dots"></span>';
  let html = '';
  if (m.image) html += `<img src="${m.image}" style="max-width:240px;border-radius:16px;margin-bottom:6px;display:block">`;
  let body = m.content;
  if (m.role == 'user') {
    body = body.replace(/\n\n\[([^\]\n]+)\]\n```[\s\S]*```$/, (_, n) => {
      html += `<span class="file"><i>${esc(n.split('.').pop())}</i>${esc(n)}</span>`;
      return '';
    });
  }
  return html + md(body);
};

function button(text, fn) {
  const b = document.createElement('button');
  text[0] == '<' ? b.innerHTML = text : b.textContent = text;
  b.onclick = fn;
  return b;
}

/* ============ RENDER ============ */
function render() {
  history();
  log.innerHTML = '';
  cur.msgs.forEach((m, i) => {
    const d = document.createElement('div');
    d.className = 'm ' + m.role;
    d.innerHTML = show(m) + '<small></small>';
    const s = d.lastChild;
    s.append(button(COPY, () => Native?.copy?.(m.content)));
    if (m.role == 'user') {
      s.append(button(EDIT, () => { if (busy) return; editAt = i; q.value = m.content; q.focus(); }));
      d.onclick = () => d.classList.toggle('sel');
    }
    log.append(d);
  });
  log.scrollTop = log.scrollHeight;
}

function history() {
  list.innerHTML = '';
  const f = find.value.toLowerCase();
  chats.filter(c => (c.title + c.msgs.map(m => m.content).join()).toLowerCase().includes(f))
       .sort((a, b) => b.id - a.id)
       .forEach(c => {
    const r = document.createElement('div');
    r.className = c == cur ? 'row on' : 'row';
    r.append(
      button(c.title, () => { if (busy) return; cur = c; editAt = null; render(); side.classList.remove('open'); }),
      button(EDIT, () => { const n = prompt('', c.title); if (n) { c.title = n; store().put(c); history(); render(); } }),
      button(DEL, () => { if (busy || !confirm('🗑 ' + c.title + '?')) return; store().delete(c.id); chats = chats.filter(x => x != c); if (cur == c) { cur = fresh(); render(); } history(); })
    );
    list.append(r);
  });
}

/* ============ UI ============ */
function ui() {
  $('load').textContent = t(0);
  $('wipe').textContent = t(1);
  q.placeholder = t(2);
  find.placeholder = t(3);
  document.querySelectorAll('[data-l]').forEach(e => e.textContent = L[S.lang][e.dataset.l]);
  document.querySelectorAll('[data-attach-label]').forEach(e => {
    e.textContent = ATTACH_L[S.lang][+e.dataset.attachLabel];
  });
  lang.value = S.lang;
  temp.value = S.temp;
  max.value = S.max;
  model.value = S.model;
  $('theme').checked = S.dark;
  for (const k of ['gmode','clear','gblur','bend','dim']) $(k).value = S[k];
  [...$('gmode').options].forEach((o, i) =>
    o.text = {ru:['Настоящее','Имитация','Выкл'],uk:['Справжнє','Імітація','Вимк'],en:['Real','Imitation','Off']}[S.lang][i]);
  $('title').textContent = M[S.model][0].split(' · ')[0].replace('Qwen 2.5','Qwen');
  look();
  if (!llm && !nativeLoaded && !busy) status.textContent = t(0);
}

/* ============ МЕНЮ ВЛОЖЕНИЙ ============ */
let attachOpen = false;
function toggleAttach(force) {
  attachOpen = force !== undefined ? force : !attachOpen;
  attachWrap.classList.toggle('open', attachOpen);
  attachWrap.setAttribute('aria-hidden', String(!attachOpen));
}
$('clip').onclick = e => { e.stopPropagation(); toggleAttach(); };
document.addEventListener('pointerdown', e => {
  if (attachOpen && !attachWrap.contains(e.target) && e.target !== $('clip')) toggleAttach(false);
});
document.querySelectorAll('.attach-item').forEach(btn => {
  btn.onclick = () => {
    const type = btn.dataset.attach;
    toggleAttach(false);
    if (type === 'camera')  Native?.pickImage?.('camera');
    else if (type === 'photo')  Native?.pickImage?.('photo');
    else if (type === 'files')  file.click();
    else if (type === 'project') { file.multiple = true; file.click(); file.multiple = false; }
  };
});

/* ============ NATIVE CALLBACKS ============ */
window.__prismToken = tok => {
  const p = window.__prismGenPromise;
  if (!p) return;
  p.msg.content += tok;
  if (p.chat === cur) {
    const el = log.lastChild;
    if (el) { el.innerHTML = show(p.msg) + '<small></small>'; log.scrollTop = log.scrollHeight; }
  }
};
window.__prismDone = () => {
  const p = window.__prismGenPromise;
  if (p) { p.resolve(); window.__prismGenPromise = null; }
};
window.__prismError = msg => {
  const p = window.__prismGenPromise;
  if (p) { p.reject(new Error(msg)); window.__prismGenPromise = null; }
};
window.__prismImage = b64 => {
  pendingImage = 'data:image/jpeg;base64,' + b64;
  status.textContent = '📷 image attached';
  setTimeout(() => { if (status.textContent === '📷 image attached') status.textContent = ''; }, 2000);
};
window.__prismDownloadProgress = (loaded, total) => {
  status.textContent = `${t(7)} ${total ? Math.round(loaded / total * 100) : 0}%`;
};
window.__prismDownloadDone = filename => {
  const r = window.__dlResolvers?.[filename];
  if (r) { r.resolve(); delete window.__dlResolvers[filename]; }
};
window.__prismDownloadError = (filename, msg) => {
  const r = window.__dlResolvers?.[filename];
  if (r) { r.reject(new Error(msg)); delete window.__dlResolvers[filename]; }
};

function downloadModel(url, filename) {
  return new Promise((resolve, reject) => {
    window.__dlResolvers = window.__dlResolvers || {};
    window.__dlResolvers[filename] = { resolve, reject };
    Native.downloadModel(url, filename);
  });
}

/* ============ CHATML ============ */
function chatml(msgs) {
  return msgs.map(m => `<|im_start|>${m.role}\n${m.content}<|im_end|>`).join('\n')
       + '\n<|im_start|>assistant\n';
}

/* ============ ЗАГРУЗКА МОДЕЛИ ============ */
async function load(ask) {
  if (busy) return;
  const [name, url, size, ram] = M[S.model];
  const free = Native?.freeMb?.() ?? 4096;
  const disk = Native?.diskMb?.() ?? 8192;
  if (ask && !confirm(`${t(5)}\n${name}\n${t(6)}: ${free} / ${disk}${free < ram || disk < size * 1.2 ? ' ⚠' : ''}`)) return;

  busy = true;
  set.close();

  try {
    if (HAS_NATIVE) {
      const filename = name.replace(/[^a-z0-9.]/gi, '_') + '.gguf';
      if (!Native.modelExists(filename)) {
        status.textContent = t(7);
        await downloadModel(url, filename);
      }
      const path = Native.getModelPath(filename);
      const threads = Math.min(6, Math.max(2, (navigator.hardwareConcurrency || 4) - 1));
      const ok = Native.llamaLoad(path, 4096, threads, 0);
      if (!ok) throw new Error('llamaLoad failed');
      nativeLoaded = true;
    } else {
      if (llm) { const old = llm; llm = null; await old.exit(); }
      const w = new Wllama({ default: new URL('./wllama/wllama.wasm', location.href).href });
      await w.loadModelFromUrl(url, {
        n_ctx: 4096, n_threads: 4, n_gpu_layers: 0, useCache: true,
        progressCallback: p => status.textContent = `${t(7)} ${Math.round(p.loaded / p.total * 100)}%`
      });
      llm = w;
    }
    localStorage.ready = S.model;
    status.textContent = '';
  } catch (e) {
    status.textContent = t(10) + ': ' + e.message;
  }
  busy = false;
}

/* ============ ГЕНЕРАЦИЯ ============ */
const icon = send.innerHTML;

async function ask() {
  if (busy) { if (HAS_NATIVE) Native.llamaAbort?.(); else ctl?.abort(); return; }

  const text = q.value.trim();
  if (!text && !pendingImage) return;
  if (!HAS_NATIVE ? !llm : !nativeLoaded) { set.showModal(); return; }

  if (editAt !== null) { cur.msgs.length = editAt; editAt = null; }
  if (!cur.msgs.length) cur.title = (text || '📷 Image').slice(0, 40);
  if (!chats.includes(cur)) chats.push(cur);

  const userMsg = { role: 'user', content: text + attach };
  if (pendingImage) { userMsg.image = pendingImage; pendingImage = null; }
  cur.msgs.push(userMsg);

  q.value = attach = '';
  q.style.height = '';

  const past = [];
  let n = 0;
  for (const m of [...cur.msgs].reverse()) {
    n += m.content.length;
    if (past.length && n > 5000) break;
    past.unshift({ role: m.role, content: m.content.slice(0, 5000) });
  }

  const a = { role: 'assistant', content: '' };
  cur.msgs.push(a);
  render();

  const chat = cur, el = log.lastChild;
  busy = true;
  send.textContent = '■';
  status.textContent = '';

  const sys = 'You are Prism AI, a helpful assistant. Reply in the language of the user (Russian, Ukrainian or English). Be concise and accurate.';

  try {
    if (HAS_NATIVE) {
      const prompt = chatml([{ role: 'system', content: sys }, ...past]);
      await new Promise((resolve, reject) => {
        window.__prismGenPromise = { resolve, reject, msg: a, chat };
        Native.llamaGenerate(prompt, +S.max, +S.temp, 0.95, 40);
      });
    } else {
      ctl = new AbortController();
      await llm.createChatCompletion({
        messages: [{ role: 'system', content: sys }, ...past],
        stream: true, max_tokens: +S.max, temperature: +S.temp, repeat_penalty: 1.1,
        abortSignal: ctl.signal,
        onData: c => {
          a.content += c.choices[0]?.delta?.content || '';
          if (cur == chat) {
            el.innerHTML = show(a) + '<small></small>';
            log.scrollTop = log.scrollHeight;
          }
        }
      });
    }
    status.textContent = '';
  } catch (e) {
    status.textContent = (HAS_NATIVE || ctl?.signal?.aborted) ? '■' : t(10) + ': ' + e.message;
  }

  busy = false;
  send.innerHTML = icon;
  store().put(chat);
  if (cur == chat) render();
}

/* ============ ИНИЦИАЛИЗАЦИЯ ============ */
M.forEach((m, i) => model.add(new Option(m[0], i)));
send.onclick = ask;

$('menu').onclick = () => { history(); side.classList.add('open'); };
log.onpointerdown = () => side.classList.remove('open');
find.oninput = history;
$('new').onclick = () => { if (busy) return; cur = fresh(); editAt = null; render(); side.classList.remove('open'); };
$('cfg').onclick = () => set.showModal();
$('load').onclick = () => load(true);
model.onchange = () => { S.model = +model.value; save(); ui(); };
for (const k of ['gmode','clear','gblur','bend','dim'])
  $(k).oninput = e => { S[k] = k == 'gmode' ? e.target.value : +e.target.value; save(); look(); };
$('pill').onclick = () => set.showModal();
set.onclick = e => { if (e.target == set) set.close(); };
status.onclick = () => { if (!HAS_NATIVE ? !llm : !nativeLoaded) if (!busy) load(true); };
q.oninput = () => { q.style.height = ''; q.style.height = Math.min(q.scrollHeight, 140) + 'px'; };
lang.onchange = () => { S.lang = lang.value; save(); ui(); };
temp.onchange = max.onchange = () => { S.temp = +temp.value; S.max = +max.value; save(); };
$('theme').onchange = e => { S.dark = e.target.checked; save(); look(); };
$('wipe').onclick = () => { if (busy || !confirm(t(1) + '?')) return; store().clear(); chats = []; cur = fresh(); render(); set.close(); };

file.onchange = async () => {
  const files = [...file.files];
  if (!files.length) return;
  let combined = '';
  for (const f of files) {
    if (f.type.startsWith('image/')) {
      const b64 = await new Promise(res => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.readAsDataURL(f);
      });
      pendingImage = b64;
      status.textContent = '📷 ' + f.name;
    } else {
      const txt = (await f.slice(0, 12000).text()).slice(0, 3000);
      combined += `\n\n[${f.name}]\n\`\`\`\n${txt}\n\`\`\``;
    }
  }
  attach = combined;
  file.value = '';
};

log.onclick = e => { if ('code' in e.target.dataset) Native?.copy?.(e.target.nextSibling.textContent); };

/* ============ STARTUP ============ */
(async () => {
  const open = indexedDB.open('ai', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('c', { keyPath: 'id' });
  db = await req(open);
  chats = await req(store().getAll());
  cur = chats.at(-1) || fresh();
  ui();
  render();
  if (localStorage.ready) {
    S.model = +localStorage.ready;
    ui();
    load(false);
  }
})();
