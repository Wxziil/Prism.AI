import {Wllama} from './wllama/index.js';
const $=id=>document.getElementById(id), [log,q,send,status,side,set,list,find,model,lang,temp,max,file,think,doc]=['log','q','send','status','side','set','list','find','model','lang','temp','max','file','think','doc'].map($);
const HF='https://huggingface.co/Qwen/';
const M=[['Qwen 2.5 0.5B · ~400 MB',HF+'Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',400,1000],
 ['Qwen 2.5 1.5B · ~1.1 GB',HF+'Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',1100,2500]];
const CTX=6144, SIZES=[256,768,1536,3072];
const T={ru:['Загрузить модель','Очистить историю','Сообщение','Поиск','Модель не загружена — откройте ⚙','Скачать модель?','Свободно ОЗУ / диска, МБ','Загрузка','Готово, работает офлайн','Новый чат','Ошибка'],
 uk:['Завантажити модель','Очистити історію','Повідомлення','Пошук','Модель не завантажена — відкрийте ⚙','Завантажити модель?','Вільно ОЗП / диска, МБ','Завантаження','Готово, працює офлайн','Новий чат','Помилка'],
 en:['Load model','Clear history','Message','Search','Model not loaded — open ⚙','Download model?','Free RAM / disk, MB','Loading','Ready, works offline','New chat','Error']};
const S=Object.assign({lang:'ru',temp:0.7,max:768,think:false,dark:true,model:0,gmode:CSS.supports('backdrop-filter','blur(1px)')&&!(navigator.deviceMemory<=2)?'real':'sim',clear:40,gblur:12,bend:40,dim:90},JSON.parse(localStorage.s||'{}'));
if(!SIZES.includes(S.max))S.max=768;
const t=i=>T[S.lang][i], save=()=>localStorage.s=JSON.stringify(S);
let db,chats=[],cur,llm,busy,ctl,editAt=null,attach='';
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const store=()=>db.transaction('c','readwrite').objectStore('c');
const fresh=()=>({id:Date.now(),title:t(9),msgs:[]});
const ico=d=>`<svg class="i" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const COPY=ico('M9 9h10v11H9zM5 15V4h10'),EDIT=ico('M4 20l1-4L16 5l3 3L8 19z'),DEL=ico('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13');
const L={ru:['Настройки','Жидкое стекло','Плотность','Размытие','Преломление','Затемнение сверху','Тёмная тема','Язык','Температура','Длина ответа'],
 uk:['Налаштування','Рідке скло','Щільність','Розмиття','Заломлення','Затемнення зверху','Темна тема','Мова','Температура','Довжина відповіді'],
 en:['Settings','Liquid glass','Tint','Blur','Refraction','Top dimming','Dark theme','Language','Temperature','Reply length']};
const W={
 ru:{sizes:['Мало','Средне','Много','Очень много'],code:'Код',run:'Запустить',dl:'Скачать',cp:'Копировать',writing:'Пишу файл…',lines:'строк',cut:'не дописан — выберите длину побольше',deleted:'Чат удалён',undo:'Вернуть',sure:'Нажмите ещё раз, чтобы удалить всё',thinking:'Думаю…',thought:'Думал',sec:'с',
  plan:'Пока не отвечай. Коротко, по пунктам, обдумай: что именно просят, как это сделать и где можно ошибиться.',go:'Твои заметки:',now:'Теперь дай окончательный ответ на запрос. Заметки не пересказывай.'},
 uk:{sizes:['Мало','Середньо','Багато','Дуже багато'],code:'Код',run:'Запустити',dl:'Завантажити',cp:'Копіювати',writing:'Пишу файл…',lines:'рядків',cut:'не дописаний — оберіть більшу довжину',deleted:'Чат видалено',undo:'Повернути',sure:'Натисніть ще раз, щоб видалити все',thinking:'Думаю…',thought:'Думав',sec:'с',
  plan:'Поки не відповідай. Коротко, по пунктах, обміркуй: що саме просять, як це зробити і де можна помилитися.',go:'Твої нотатки:',now:'Тепер дай остаточну відповідь на запит. Нотатки не переказуй.'},
 en:{sizes:['Short','Medium','Long','Very long'],code:'Code',run:'Run',dl:'Download',cp:'Copy',writing:'Writing file…',lines:'lines',cut:'unfinished — pick a longer reply length',deleted:'Chat deleted',undo:'Undo',sure:'Tap again to delete everything',thinking:'Thinking…',thought:'Thought for',sec:'s',
  plan:'Do not answer yet. Briefly, as bullet points, think: what exactly is asked, how to do it and what could go wrong.',go:'Your notes:',now:'Now give the final answer to the request. Do not repeat the notes.'}};
const w=()=>W[S.lang];
// refraction: displacement map bends the backdrop near the rounded edges
const lenses=[...document.querySelectorAll('header .glass, footer.glass')].map((el,i)=>{
 document.body.insertAdjacentHTML('beforeend',`<svg width="0" height="0" style="position:absolute"><filter id="lens${i}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage result="m" preserveAspectRatio="none"/><feGaussianBlur in="SourceGraphic" result="b"/><feDisplacementMap in="b" in2="m" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`);
 const f=$('lens'+i),img=f.firstChild;
 new ResizeObserver(()=>{const w=el.offsetWidth,h=el.offsetHeight;if(!w||!h)return;
  const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d'),d=g.createImageData(w,h),r=Math.min(h/2,27),B=18;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const px=x+.5-w/2,py=y+.5-h/2,qx=Math.abs(px)-w/2+r,qy=Math.abs(py)-h/2+r;
   const ox=Math.max(qx,0),oy=Math.max(qy,0),l=Math.hypot(ox,oy),inside=r-l-Math.min(Math.max(qx,qy),0),k=Math.max(0,1-inside/B)**2;
   const nx=l?ox/l:+(qx>qy),ny=l?oy/l:+(qy>=qx),p=(y*w+x)*4;
   d.data.set([128-Math.sign(px)*nx*k*127,128-Math.sign(py)*ny*k*127,128,255],p)}
  g.putImageData(d,0,0);img.setAttribute('width',w);img.setAttribute('height',h);img.setAttribute('href',c.toDataURL())}).observe(el);
 return [el,f]});
function look(){const b=document.body,st=b.style;b.className=(S.dark?'dark':'')+({real:'',sim:' sim',off:' solid'})[S.gmode];
 st.setProperty('--a',.15+S.clear*.0085);st.setProperty('--blur',S.gblur+'px');st.setProperty('--scrim',S.dim/100);
 for(const [el,f] of lenses){f.lastChild.setAttribute('scale',S.bend);f.children[1].setAttribute('stdDeviation',S.gblur);el.style.backdropFilter=S.gmode=='real'?`url(#${f.id}) saturate(180%)`:''}
 window.Native?.theme(S.dark)}
const esc=s=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const inline=s=>esc(s.trim()).replace(/`([^`\n]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/^#{1,6} (.*)$/gm,'<b>$1</b>').replace(/^[*-] /gm,'• ');
const EXT={html:'html',javascript:'js',js:'js',python:'py',py:'py',css:'css',json:'json',java:'java',kotlin:'kt',cpp:'cpp',c:'c',bash:'sh',sh:'sh'};
const GLOBE='<svg class="i" viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18"/></svg>';
const isPage=c=>/^\s*<(!doctype html|html)/i.test(c);
// text -> html; long code blocks and web pages become file cards
function md(text,files,live,title){
 if(isPage(text))text='```html\n'+text;
 const parts=text.split('```');
 return parts.map((p,i)=>{if(!(i%2))return inline(p);
  const open=i==parts.length-1, head=p.match(/^([\w+#-]*)[ \t]*\r?\n/), code=(head?p.slice(head[0].length):p).replace(/\n$/,'');
  let type=(head?head[1]:live&&open?p:'').toLowerCase();if(isPage(code))type='html';
  const n=code.split('\n').length;
  if(!(n>12||type=='html'&&(n>4||live&&open||isPage(code))))return `<pre><button data-code>⧉</button><code>${esc(code)}</code></pre>`;
  const ext=EXT[type]||'txt', page=code.match(/<title>([^<]+)<\/title>/i)?.[1];
  const name=(page||title).replace(/[\\/:*?"<>|\n]+/g,' ').trim().slice(0,40)||'file';
  files.push({name,ext,code});
  const sub=live&&open?`${w().writing} ${n} ${w().lines}`:`${w().code} · ${ext.toUpperCase()}${open?' · '+w().cut:''}`;
  return `<button class="card${live&&open?' live':''}" data-file="${files.length-1}"><i>${GLOBE}</i><div><b>${esc(name)}</b><span>${esc(sub)}</span></div></button>`}).join('')}
// fills one message element; the thinking block is kept between frames so it stays open/closed
function paint(el,m,text,live){
 const body=el.querySelector('.body');
 if(m.role=='user'){let card='';const t=text.replace(/\n\n\[([^\]\n]+)\]\n```[\s\S]*```$/,(_,n)=>{card=`<span class="file"><i>${esc(n.split('.').pop())}</i>${esc(n)}</span>`;return ''});
  el.files=[];body.innerHTML=inline(t)+card;return}
 if(m.think!==undefined){let d=el.querySelector('.think');
  if(!d){d=document.createElement('details');d.className='think';d.innerHTML='<summary></summary><div></div>';el.prepend(d)}
  d.firstChild.textContent=m.secs===undefined?w().thinking:`${w().thought} ${m.secs} ${w().sec}`;
  d.lastChild.innerHTML=inline(m.think)}
 el.files=[];
 body.innerHTML=text?md(text,el.files,live,el.title0):live?(m.think!==undefined&&m.secs===undefined?'':'<span class="dots"></span>'):'—'}
// freshly printed characters fade in: remember when each piece appeared and keep its animation going across re-renders
function fade(body,marks,now){
 const nodes=[],it=document.createTreeWalker(body,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement.closest('.card')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
 while(it.nextNode())nodes.push(it.currentNode);
 const total=nodes.reduce((a,n)=>a+n.length,0);
 while(marks.length&&marks.at(-1).end>total)marks.pop();
 if(total>(marks.at(-1)?.end??0))marks.push({end:total,at:now});
 while(marks.length>1&&now-marks[1].at>500)marks.shift();
 let pos=0;
 for(const node of nodes){const start=pos,end=pos+=node.length;
  let prev=0;const cuts=[];
  for(const k of marks){const a=Math.max(prev,start),b=Math.min(k.end,end);if(b>a&&now-k.at<500)cuts.push([a-start,b-start,now-k.at]);prev=k.end}
  for(let j=cuts.length-1;j>=0;j--){const [a,b,age]=cuts[j];const tail=node.splitText(a);tail.splitText(b-a);
   const sp=document.createElement('span');sp.className='fade';sp.style.animationDelay=`-${age}ms`;tail.replaceWith(sp);sp.append(tail)}}}
// reveals the reply evenly, however unevenly the model produces it
function typer(el,m){
 let shown=0,last=performance.now(),done=null,raf;const marks=[];
 const step=now=>{
  if(!el.isConnected){done?.();return}
  const dt=now-last;
  if(dt>=30){last=now;const stick=log.scrollHeight-log.scrollTop-log.clientHeight<80;
   const left=m.content.length-shown;shown+=Math.min(left,Math.max(1,Math.round(left*Math.min(dt,100)/350)));
   const full=shown>=m.content.length;
   paint(el,m,m.content.slice(0,shown).replace(/`{1,2}$/,''),true);fade(el.querySelector('.body'),marks,now);
   if(stick)log.scrollTop=log.scrollHeight;
   if(done&&full){setTimeout(done,450);return}}
  raf=requestAnimationFrame(step)};
 raf=requestAnimationFrame(step);
 return ()=>el.isConnected?new Promise(ok=>done=ok):Promise.resolve()}
function button(text,fn){const b=document.createElement('button');text[0]=='<'?b.innerHTML=text:b.textContent=text;b.onclick=fn;return b}
function render(){
 history();log.innerHTML='';
 cur.msgs.forEach((m,i)=>{const d=document.createElement('div');d.className='m '+m.role;d.innerHTML='<div class="body"></div><small></small>';d.title0=cur.title;paint(d,m,m.content,false);
  const s=d.lastChild;s.append(button(COPY,()=>Native.copy(m.content)));
  if(m.role=='user')s.append(button(EDIT,()=>{if(busy)return;editAt=i;q.value=m.content;q.focus()}));if(m.role=='user')d.onclick=()=>d.classList.toggle('sel');log.append(d)});
 log.scrollTop=log.scrollHeight}
// leaving a chat stops its running reply
function leave(){if(busy){ctl?.abort();send.innerHTML=icon}editAt=null}
function openChat(c){if(c!=cur){leave();cur=c;render()}side.classList.remove('open')}
function newChat(){leave();cur=fresh();render();q.value=attach='';q.style.height='';status.textContent=llm||busy?'':t(0);side.classList.remove('open')}
let toastTimer;
function toast(text,action,fn){const el=$('toast');el.textContent=text;el.append(button(action,()=>{el.textContent='';fn()}));
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.textContent='',5000)}
function remove(c){
 const current=c==cur;if(current)leave();
 chats=chats.filter(x=>x!=c);store().delete(c.id);if(current){cur=fresh();render()}history();
 toast(w().deleted,w().undo,()=>{chats.push(c);store().put(c);if(current&&!cur.msgs.length){cur=c;render()}history()})}
function rename(c,row){
 const i=document.createElement('input');i.value=c.title;row.firstChild.replaceWith(i);i.focus();i.select();
 i.onkeydown=e=>{if(e.key=='Enter')i.blur()};
 i.onblur=()=>{const n=i.value.trim();if(n){c.title=n;if(chats.includes(c))store().put(c)}history()}}
function history(){list.innerHTML='';const f=find.value.toLowerCase();
 chats.filter(c=>(c.title+c.msgs.map(m=>m.content).join()).toLowerCase().includes(f)).sort((a,b)=>b.id-a.id).forEach(c=>{
  const r=document.createElement('div');r.className=c==cur?'row on':'row';
  r.append(button(c.title,()=>openChat(c)),button(EDIT,()=>rename(c,r)),button(DEL,()=>remove(c)));
  list.append(r)})}
// a second tap confirms, instead of a browser dialog
function confirmTap(b,label,fn){
 if(b.dataset.sure){delete b.dataset.sure;fn();return}
 const old=b.textContent;b.dataset.sure=1;b.textContent=label;
 setTimeout(()=>{if(b.dataset.sure){delete b.dataset.sure;b.textContent=old}},4000)}
// which language was the question asked in? small models need to be told explicitly
function langOf(texts){
 for(const x of texts){const s=x.split('\n\n[')[0].toLowerCase();
  if(/[іїєґ]/.test(s))return 'uk';
  if(/[ыэъё]/.test(s))return 'ru';
  if(/(^|[^а-я])(що|як|чому|добре|дякую|будь ласка|мене|тобі|напиши мені|доброго ранку)($|[^а-я])/.test(s))return 'uk';
  if(/(^|[^а-я])(что|как|почему|привет|хорошо|спасибо|пожалуйста|меня|тебе|сделай)($|[^а-я])/.test(s))return 'ru';
  if(/[a-z]{2}/.test(s)&&!/[а-я]/.test(s))return 'en'}
 return S.lang}
const REPLY={uk:['Відповідай ТІЛЬКИ українською мовою. Не вживай російських слів.','Відповідай українською.'],
 ru:['Отвечай ТОЛЬКО на русском языке.','Отвечай на русском.'],en:['Reply ONLY in English.','Reply in English.']};
function ui(){$('load').textContent=t(0);$('wipe').textContent=t(1);q.placeholder=t(2);find.placeholder=t(3);
 document.querySelectorAll('[data-l]').forEach(e=>e.textContent=L[S.lang][e.dataset.l]);
 [...max.options].forEach((o,i)=>o.text=w().sizes[i]);think.setAttribute('aria-pressed',S.think);
 $('run').textContent=w().run;$('dl').textContent=w().dl;$('cp').textContent=w().cp;
 lang.value=S.lang;temp.value=S.temp;max.value=S.max;model.value=S.model;$('theme').checked=S.dark;
 for(const k of ['gmode','clear','gblur','bend','dim'])$(k).value=S[k];
 [...$('gmode').options].forEach((o,i)=>o.text={ru:['Настоящее','Имитация','Выкл'],uk:['Справжнє','Імітація','Вимк'],en:['Real','Imitation','Off']}[S.lang][i]);
 $('title').textContent=M[S.model][0].split(' · ')[0].replace('Qwen 2.5','Qwen');
 look();if(!llm&&!busy)status.textContent=t(0)}
async function load(ask){
 if(busy)return;const [name,url,size,ram]=M[S.model],free=Native.freeMb(),disk=Native.diskMb();
 busy=true;closeSheet(set);
 try{if(llm){const old=llm;llm=null;await old.exit()}
  const w=new Wllama({default:new URL('./wllama/wllama.wasm',location.href).href});
  await w.loadModelFromUrl(url,{n_ctx:CTX,n_threads:1,n_gpu_layers:0,useCache:true,progressCallback:p=>status.textContent=`${t(7)} ${Math.round(p.loaded/p.total*100)}%`});
  llm=w;localStorage.ready=S.model;status.textContent=''}
 catch(e){status.textContent=t(10)+': '+e.message}
 busy=false}
const icon=send.innerHTML;
let queued=false;
const SYS='You are Prism AI, a helpful assistant. When asked for a game, web page or app, give one complete self-contained HTML file with inline CSS and JavaScript in a single ```html block, with a <title>, playable by touch.';
const generate=(messages,max_tokens,temperature,onText)=>llm.createChatCompletion({messages,stream:true,max_tokens,temperature,repeat_penalty:1.1,abortSignal:ctl.signal,
 onData:c=>onText(c.choices[0]?.delta?.content||'')});
async function ask(){
 if(busy){if(ctl?.signal.aborted&&q.value.trim())queued=true;else ctl?.abort();return}
 const text=q.value.trim();if(!text)return;if(!llm){openSheet(set);return}
 if(editAt!==null){cur.msgs.length=editAt;editAt=null}
 if(!cur.msgs.length)cur.title=text.slice(0,40);
 if(!chats.includes(cur))chats.push(cur);
 cur.msgs.push({role:'user',content:text+attach});q.value=attach='';q.style.height='';
 // the context window holds history + reply, so longer replies leave less room for history
 const room=(CTX-S.max-(S.think?800:300))*2, past=[];let n=0;
 for(const m of [...cur.msgs].reverse()){n+=m.content.length;if(past.length&&n>room)break;past.unshift({role:m.role,content:m.content.slice(0,room)})}
 const a={role:'assistant',content:''};if(S.think)a.think='';cur.msgs.push(a);render();
 const chat=cur,el=log.lastChild;busy=true;ctl=new AbortController();send.textContent='■';status.textContent='';
 const finish=typer(el,a),start=Date.now();
 const code=langOf(cur.msgs.filter(m=>m.role=='user').map(m=>m.content).reverse()),say=W[code];
 const messages=[{role:'system',content:SYS+' '+REPLY[code][0]},...past];
 messages.at(-1).content+=`\n\n(${REPLY[code][1]})`;
 try{
  if(a.think!==undefined){
   const last=messages.at(-1),asked=last.content;
   last.content=asked+'\n\n'+say.plan;
   await generate(messages,300,.3,d=>a.think+=d);
   a.secs=Math.round((Date.now()-start)/1000);
   last.content=`${asked}\n\n${say.go}\n${a.think}\n\n${say.now} ${REPLY[code][1]}`}
  await generate(messages,S.max,+S.temp,d=>a.content+=d);status.textContent=''}
 catch(e){status.textContent=ctl.signal.aborted?'■':t(10)+': '+e.message}
 if(a.think!==undefined)a.secs??=Math.round((Date.now()-start)/1000);
 if(!a.content&&ctl.signal.aborted)chat.msgs.pop();
 if(chats.includes(chat))store().put(chat); // a chat deleted meanwhile stays deleted
 await finish();
 if(cur!=chat)status.textContent='';
 busy=false;send.innerHTML=icon;if(cur==chat){const y=log.scrollTop,stick=log.scrollHeight-y-log.clientHeight<80;render();if(!stick)log.scrollTop=y}
 if(queued){queued=false;ask()}}
// bottom sheets slide in and out
function openSheet(d){d.classList.remove('out');if(!d.open)d.showModal()}
function closeSheet(d){if(!d.open||d.classList.contains('out'))return;d.classList.add('out');
 setTimeout(()=>{if(d.classList.contains('out')){d.close();d.classList.remove('out')}},260)}
for(const d of [set,doc]){d.onclick=e=>{if(e.target==d)closeSheet(d)};d.oncancel=e=>{e.preventDefault();closeSheet(d)}}
let opened;
function openFile(f){opened=f;const full=f.name+'.'+f.ext;$('dname').textContent=full;$('src').textContent=f.code;$('run').hidden=f.ext!='html';openSheet(doc)}
$('run').onclick=()=>Native.run(opened.name,opened.code);
$('dl').onclick=()=>Native.save(opened.name+'.'+opened.ext,opened.code);
$('cp').onclick=()=>Native.copy(opened.code);
think.onclick=()=>{S.think=!S.think;save();think.setAttribute('aria-pressed',S.think)};
new ResizeObserver(()=>document.body.style.setProperty('--foot',document.querySelector('footer').offsetHeight+'px')).observe(document.querySelector('footer'));
M.forEach((m,i)=>model.add(new Option(m[0],i)));
send.onclick=ask;
$('menu').onclick=()=>{history();side.classList.add('open')};
log.onpointerdown=()=>side.classList.remove('open');find.oninput=history;
$('new').onclick=newChat;
$('cfg').onclick=()=>openSheet(set);$('load').onclick=()=>{if(busy)return;const [,,size,ram]=M[S.model],free=Native.freeMb(),disk=Native.diskMb();
 confirmTap($('load'),`${t(5)} ${t(6)}: ${free} / ${disk}${free<ram||disk<size*1.2?' ⚠':''}`,()=>load(true))};
model.onchange=()=>{S.model=+model.value;save();ui()};
for(const k of ['gmode','clear','gblur','bend','dim'])$(k).oninput=e=>{S[k]=k=='gmode'?e.target.value:+e.target.value;save();look()};
$('pill').onclick=()=>openSheet(set);
status.onclick=()=>{if(!llm&&!busy){openSheet(set);$('load').click()}};
q.oninput=()=>{q.style.height='';q.style.height=Math.min(q.scrollHeight,140)+'px'};
lang.onchange=()=>{S.lang=lang.value;save();ui()};
temp.onchange=max.onchange=()=>{S.temp=+temp.value;S.max=+max.value;save()};
$('theme').onchange=e=>{S.dark=e.target.checked;save();look()};
$('wipe').onclick=()=>confirmTap($('wipe'),w().sure,()=>{leave();store().clear();chats=[];cur=fresh();render();closeSheet(set)});
$('clip').onclick=()=>file.click();
file.onchange=async()=>{const f=file.files[0];if(!f)return;attach=`\n\n[${f.name}]\n\`\`\`\n${(await f.slice(0,12000).text()).slice(0,3000)}\n\`\`\``;status.textContent='📎 '+f.name;file.value=''};
log.onclick=e=>{if('code' in e.target.dataset)return Native.copy(e.target.nextSibling.textContent);
 const card=e.target.closest('.card');if(card){const f=card.closest('.m').files[card.dataset.file];if(f)openFile(f)}};
const open=indexedDB.open('ai',1);open.onupgradeneeded=()=>open.result.createObjectStore('c',{keyPath:'id'});
db=await req(open);chats=await req(store().getAll());
cur=chats.at(-1)||fresh();ui();render();
if(localStorage.ready){S.model=+localStorage.ready;ui();load(false)}
