{
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const COLS=['members','projects','todos','items','minutes','files','ptodos','minfo','points'];
const COL={member:'members',project:'projects',todo:'todos',item:'items',minute:'minutes',ptodo:'ptodos',minfo:'minfo'};
const D=Object.fromEntries(COLS.map(c=>[c,[]]));          // 共有データの写し
const ready=new Set();
const STAT={fixed:['確定事項','fixed'],open:['確認事項','open_'],memo:['メモ','memo']};
const st=i=>STAT[i?.status]?i.status:'open';               // 以前の「確認待ち」は確認事項として扱う
const TERM={week:'今週のToDo',long:'長期的なToDo'};
const term=t=>t.term==='long'?'long':'week';
const S={view:'todo',pid:'',mid:'',q:'',who:'',proj:'',due:'',done:false,qa:{},draft:null,on:false,ban:{},pick:false,mb:'',pdone:false,pd:{},pm:'',pr:'all',mw:''};
const mq=matchMedia('(max-width:700px)');              // スマホ表示
const top0=()=>{scrollTo(0,0);document.querySelector('main').scrollTop=0};
let db=null,assets=null,downloads=null,slow=false,dead='',pend=[];

// ---- 日付 ----
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const today=()=>iso(new Date());
const plus=n=>{const d=new Date();d.setDate(d.getDate()+n);return iso(d)};
const day=s=>{const[y,m,d]=String(s).split('-').map(Number);return new Date(y,m-1,d)};
const jd=s=>{if(!s)return'';const d=day(s);return(d.getFullYear()===new Date().getFullYear()?'':d.getFullYear()+'/')+`${d.getMonth()+1}/${d.getDate()}（${'日月火水木金土'[d.getDay()]}）`};
const diff=s=>Math.round((day(s)-day(today()))/864e5);
const dueTxt=(s,done)=>{if(!s)return'';const n=diff(s);if(done)return`<span>${jd(s)}</span>`;return n<0?`<span class="late">${-n}日超過</span>`:n===0?'<span class="late">今日まで</span>':n===1?'<span>明日まで</span>':`<span>${jd(s)}まで</span>`};

// ---- 参照 ----
const get=(c,id)=>D[c].find(x=>x.id===id);
const nm=(c,id)=>get(c,id)?.name||'';
const projs=()=>[...D.projects].sort((a,b)=>!!a.archived-!!b.archived||a.at-b.at);
const mems=()=>[...D.members].sort((a,b)=>a.at-b.at);
const hit=(...t)=>S.q.toLowerCase().split(/\s+/).every(w=>t.join(' ').toLowerCase().includes(w));
const HUE=['#2850d2','#a8436f','#0e7480','#8a5a12','#6a4bb8','#b8450c','#3d6b35','#4a5670'];
const av=(m,c='')=>`<span class="av ${c}" style="background:${HUE[Math.max(0,mems().findIndex(x=>x.id===m.id))%HUE.length]}" aria-hidden="true">${esc([...m.name][0])}</span>`;
const opts=(list,v,first)=>`<option value="">${first}</option>`+list.map(x=>`<option value="${esc(x.id)}"${x.id===v?' selected':''}>${esc(x.name)}${x.archived?'（終了）':''}</option>`).join('');
const qa=(id,act,ph,btn='追加')=>`<form class="qa w" data-act="${act}" id="f-${esc(id)}"><input id="${esc(id)}" value="${esc(S.qa[id])}" placeholder="${ph}" aria-label="${ph}" autocomplete="off" maxlength="300"><button>${btn}</button></form>`;

// ---- 保存（同じ書類への書き込みは順番に） ----
const chain={};
const why=e=>e?.code==='resource-exhausted'?'無料で使える保存回数か容量の上限に達しました。明日もう一度試すか、不要なPDFを削除してください':e?.code==='permission-denied'?'保存できませんでした。共有リンクが正しいか確認してください':'保存できませんでした。通信を確認して、もう一度お試しください';
function write(path,op,data){
  if(!db){toast('まだ保存できる状態ではありません');return Promise.reject(Error('no db'))}
  const p=(chain[path]||Promise.resolve()).catch(()=>{}).then(()=>data===undefined?db.doc(path)[op]():db.doc(path)[op](data));
  chain[path]=p;return p.catch(e=>{toast(why(e));throw e});
}
const add=(c,data)=>{const id=db?db.collection(c).doc().id:'x';return write(`${c}/${id}`,'set',{...data,at:Date.now()}).then(()=>id)};
const upd=(c,id,data)=>write(`${c}/${id}`,'update',data);
let tT,undoFn,endFn;
function toast(msg,undo,end){
  clearTimeout(tT);endFn?.();undoFn=undo;endFn=end;$('tt').textContent=msg;$('tu').hidden=!undo;
  const t=$('toast');t.hidden=false;try{t.hidePopover();}catch{}try{t.showPopover()}catch{}
  tT=setTimeout(hideToast,undo?9000:4500);
}
function hideToast(){clearTimeout(tT);const e=endFn;endFn=undoFn=null;try{$('toast').hidePopover()}catch{}$('toast').hidden=true;e?.()}
async function del(rows,msg){
  const keep=rows.map(([c,id])=>{const{id:_,...d}=get(c,id);return[`${c}/${id}`,d]});
  await Promise.all(keep.map(([p])=>write(p,'delete')));
  const blobs=keep.filter(([p,d])=>p.startsWith('files/')&&d.assetId).map(([,d])=>d.assetId);
  toast(msg,()=>{endFn=null;Promise.all(keep.map(([p,d])=>write(p,'set',d))).catch(()=>{})},()=>blobs.forEach(b=>assets?.delete(b).catch(()=>{})));
}

// ---- 画面 ----
const taskHtml=(t,k='todo')=>`<li class="task${t.done?' done':''}" id="t-${esc(t.id)}"><label><input type="checkbox" id="c-${esc(t.id)}" data-act="check" data-t="${k}" data-id="${esc(t.id)}"${t.done?' checked':''} aria-label="完了：${esc(t.title)}"></label><button class="open" data-act="edit" data-t="${k}" data-id="${esc(t.id)}">${t.high&&!t.done?'<span class="hi">優先</span>':''}<span class="t">${esc(t.title)}</span><span class="meta">${dueTxt(t.due,t.done)}${(x=>x?`<span>${esc(x)}</span>`:'')(k==='todo'?nm('projects',t.projectId):nm('members',t.memberId))}${t.note?'<span>メモあり</span>':''}</span></button></li>`;
const tsort=(a,b)=>!!a.done-!!b.done||(a.done?(b.doneAt||0)-(a.doneAt||0):(a.due||'9')<(b.due||'9')?-1:(a.due||'9')>(b.due||'9')?1:!!b.high-!!a.high||a.at-b.at);

const mwho=()=>S.mw==='none'&&D.todos.some(t=>!get('members',t.memberId))||get('members',S.mw)?S.mw:mems()[0]?.id||'none';
function vTodo(){
  if(!D.members.length&&!D.todos.length)return empty('社員を追加して始めましょう','名前を入れると、その人専用のToDoリストができます。',qa('qa-member','qmember','例：山田 花子'));
  const f=t=>(!S.proj||t.projectId===S.proj)&&(S.done||!t.done)&&(!S.due||!t.done&&t.due&&(S.due==='late'?diff(t.due)<0:diff(t.due)<=7))&&hit(t.title,t.note||'',nm('projects',t.projectId),nm('members',t.memberId));
  const col=(m,all)=>{const id=m?m.id:'none';
    const part=k=>{const mine=all.filter(t=>term(t)===k),l=mine.filter(f).sort(tsort),left=mine.filter(t=>!t.done).length;
      return`<div class="part ${k}" id="pt-${k}-${esc(id)}"><h3>${TERM[k]}<span>${left}</span></h3><ul class="list">${l.map(t=>taskHtml(t)).join('')}</ul>${l.length?'':`<p class="none">${S.q||S.proj||S.due?'条件に合うものはありません':mine.length?'すべて完了しています':'まだありません'}</p>`}${m?qa(`qa-t-${k}-${id}`,'qtodo',k==='week'?'今週やること':'長期で進めること'):''}</div>`};
    return`<section class="col" id="col-${esc(id)}"><div class="who">${m?av(m):'<span class="av" style="background:#6b7285">？</span>'}<div><h2>${esc(m?m.name:'担当なし')}</h2><span class="sub">${esc(m?.role)}</span></div><div>${m?`<button class="txt" data-act="openmem" data-id="${esc(id)}" aria-label="${esc(m.name)}のプロフィール">プロフィール</button>`:''}</div></div>${part('week')}${part('long')}</section>`};
  const lost=D.todos.filter(t=>!get('members',t.memberId));
  const chip=(k,v,l)=>`<button class="chip" id="ch-${k}-${v||'all'}" data-act="chip" data-k="${k}" data-v="${v}" aria-pressed="${S[k]===v}">${l}</button>`;
  const ph=mq.matches,cur=mwho(),left=l=>l.filter(t=>!t.done).length;
  const strip=ph?`<div class="mt" role="group" aria-label="社員を切り替え">${mems().map(m=>`<button class="mtb" id="mt-${esc(m.id)}" data-act="mwho" data-id="${esc(m.id)}" aria-pressed="${m.id===cur}">${av(m,'s')}${esc(m.name)}<b>${left(D.todos.filter(t=>t.memberId===m.id))}</b></button>`).join('')}${lost.length?`<button class="mtb" id="mt-none" data-act="mwho" data-id="none" aria-pressed="${cur==='none'}">担当なし<b>${left(lost)}</b></button>`:''}</div>`:'';
  return strip+`<div class="bar"><select id="s-who" data-f="who" aria-label="社員で絞り込む">${opts(mems(),S.who,'全員')}</select><select id="s-proj" data-f="proj" aria-label="プロジェクトで絞り込む">${opts(projs(),S.proj,'すべてのプロジェクト')}</select>${chip('due','late','期限切れ')}${chip('due','week','7日以内')}<button class="chip" id="ch-done" data-act="tdone" aria-pressed="${S.done}">完了も表示</button></div><div class="cols">${mems().filter(m=>ph?m.id===cur:!S.who||m.id===S.who).map(m=>col(m,D.todos.filter(t=>t.memberId===m.id))).join('')}${lost.length&&(ph?cur==='none':!S.who)?col(null,lost):''}</div>`;
}

const itemMeta=i=>`${nm('members',i.ownerId)?`<span>${esc(nm('members',i.ownerId))}</span>`:''}${st(i)==='fixed'?(i.fixedOn?`<span>${jd(i.fixedOn)} 確定</span>`:''):dueTxt(i.due)}`;
const team=p=>(p.members||[]).map(i=>get('members',i)).filter(Boolean);
const itHit=i=>hit(i.text,i.note||'',nm('members',i.ownerId));
const ofP=(p,k)=>D.items.filter(i=>i.projectId===p.id&&(!k||st(i)===k));
function vProjects(){
  if(!D.projects.length)return empty('プロジェクトを追加しましょう','プロジェクトごとに、説明・主要メンバー・確定事項・確認事項・メモをまとめておけます。',qa('qa-project','qproject','例：新サイト制作'));
  const p=get('projects',S.pid);
  if(!p){
    const l=projs().filter(p=>hit(p.name,p.note||'',...team(p).map(m=>m.name))||S.q&&(ofP(p).some(itHit)||D.ptodos.some(t=>t.projectId===p.id&&hit(t.title))));
    return l.length?`<div class="plist">${l.map(p=>`<button class="pcard" id="p-${esc(p.id)}" data-act="proj" data-id="${esc(p.id)}"><h2>${esc(p.name)}${p.archived?'<span class="sub">（終了）</span>':''}</h2><span class="pnote sub">${esc(p.note)}</span><span class="pfoot"><span class="avs">${team(p).slice(0,5).map(m=>av(m,'s')).join('')}${team(p).length>5?`<span class="sub">＋${team(p).length-5}</span>`:''}</span><span class="cnt"><span class="fx">確定 <b>${ofP(p,'fixed').length}</b></span><span class="op">確認 <b>${ofP(p,'open').length}</b></span></span></span></button>`).join('')}</div>`:'<p class="none">見つかりません</p>';
  }
  const mm=team(p);
  const people=S.pick?`${mems().map(m=>`<button class="mchip" id="mc-${esc(m.id)}" data-act="mem" data-id="${esc(m.id)}" aria-pressed="${(p.members||[]).includes(m.id)}">${av(m,'s')}${esc(m.name)}</button>`).join('')||'<span class="sub">先に「＋ 社員」から登録してください</span>'}<button class="txt" id="mdone" data-act="pickm">完了</button>`
    :`${mm.map(m=>`<button class="mchip" id="mv-${esc(m.id)}" data-act="openmem" data-id="${esc(m.id)}">${av(m,'s')}${esc(m.name)}</button>`).join('')}<button class="txt w" id="mpick" data-act="pickm">${mm.length?'変更':'＋ 主要メンバーを選ぶ'}</button>`;
  const ban=k=>{const all=ofP(p,k),l=all.filter(itHit).sort((a,b)=>k==='open'&&(a.due||'9')!==(b.due||'9')?(a.due||'9')<(b.due||'9')?-1:1:k==='fixed'&&(a.fixedOn||'')!==(b.fixedOn||'')?(a.fixedOn||'')<(b.fixedOn||'')?1:-1:b.at-a.at),on=!!S.ban[k]||!!S.q&&l.length>0;
    const mv={fixed:['open','確認事項に戻す'],open:['fixed','確定にする'],memo:['open','確認事項へ移す']}[k];
    return`<section class="ban ${STAT[k][1]}" id="st-${k}"><button class="bh" id="bh-${k}" data-act="ban" data-k="${k}" aria-expanded="${on}"><span class="bt">${STAT[k][0]}</span><span class="bn">${all.length}件</span><span class="ar" aria-hidden="true"></span></button>${on?`<div class="bb"><ul class="list">${l.map(i=>`<li class="it" id="i-${esc(i.id)}"><button class="open" data-act="edit" data-t="item" data-id="${esc(i.id)}"><span class="pre">${esc(i.text)}</span>${i.note?`<span class="sub pre">${esc(i.note)}</span>`:''}<span class="meta">${itemMeta(i)}</span></button><div class="mv w"><button data-act="move" data-id="${esc(i.id)}" data-s="${mv[0]}">${mv[1]}</button></div></li>`).join('')}</ul>${l.length?'':`<p class="none">${S.q?'見つかりません':'まだありません。下の欄から書き足せます。'}</p>`}${k==='memo'?`<form class="qa w" data-act="qitem" id="f-memo-${esc(p.id)}"><textarea id="qa-i-memo-${esc(p.id)}" rows="2" placeholder="メモを書く" aria-label="メモを書く">${esc(S.qa['qa-i-memo-'+p.id])}</textarea><button>追加</button></form>`:qa(`qa-i-${k}-${p.id}`,'qitem',STAT[k][0]+'を書き足す')}</div>`:''}</section>`};
  const pt=D.ptodos.filter(t=>t.projectId===p.id),left=pt.filter(t=>!t.done).length,pl=pt.filter(t=>(S.pdone||!t.done)&&hit(t.title,t.note||'',nm('members',t.memberId))).sort(tsort);
  return`<button class="txt plback" data-act="plist">‹ プロジェクト一覧</button>
  <div class="phead"><h2>${esc(p.name)}</h2><button class="txt w" data-act="edit" data-t="project" data-id="${esc(p.id)}">編集</button>${p.note?`<p>${esc(p.note)}</p>`:`<p class="w"><button class="txt" style="padding:0" data-act="edit" data-t="project" data-id="${esc(p.id)}">＋ 説明を書く</button></p>`}</div>
  <div class="team" role="group" aria-label="主要メンバー"><span class="sub">主要メンバー</span>${people}</div>
  <div class="bans">${ban('fixed')}${ban('open')}${ban('memo')}</div>
  <section class="ptd" id="ptd"><h3>プロジェクトToDo<span>${left}</span></h3><ul class="list">${pl.map(t=>taskHtml(t,'ptodo')).join('')}</ul>${pl.length?'':`<p class="none">${S.q?'見つかりません':pt.length?'すべて完了しています':'まだありません'}</p>`}${qa('qa-p-'+p.id,'qptodo','プロジェクトでやること')}${pt.length>left?`<button class="txt" id="pdone" data-act="pdone">${S.pdone?'完了を隠す':`完了した${pt.length-left}件を表示`}</button>`:''}</section>`;
}

const msort=(a,b)=>a.date<b.date?1:a.date>b.date?-1:b.at-a.at;
const pdfs=id=>D.files.filter(f=>f.minuteId===id).sort((a,b)=>a.at-b.at);
const people=m=>[...(m.people||[]).map(i=>nm('members',i)).filter(Boolean),m.guests].filter(Boolean).join('、');
const size=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
const mlist=()=>D.minutes.filter(m=>(!S.proj||m.projectId===S.proj)&&hit(m.title,m.body||'',nm('projects',m.projectId),people(m),...pdfs(m.id).map(f=>f.name))).sort(msort);
const curMin=()=>{const l=mlist();return l.find(m=>m.id===S.mid)||l[0]};
function vMinutes(){
  if(!D.minutes.length)return empty('最初の議事録を書きましょう','日付・参加者・内容を残して、資料のPDFも一緒に貼っておけます。','<button class="pri w" data-act="new" data-t="minute">＋ 議事録を書く</button>');
  const l=mlist(),m=curMin();
  const bar=`<div class="bar"><select id="s-proj" data-f="proj" aria-label="プロジェクトで絞り込む">${opts(projs(),S.proj,'すべてのプロジェクト')}</select></div>`;
  if(!m)return bar+'<p class="none">条件に合う議事録はありません</p>';
  const fs=pdfs(m.id),its=D.items.filter(i=>i.minuteId===m.id).sort((a,b)=>a.at-b.at);
  return bar+`<div class="min${S.on?' on':''}"><div class="ml">${l.map(x=>{const n=pdfs(x.id).length;return`<button class="mrow" id="m-${esc(x.id)}" data-act="openmin" data-id="${esc(x.id)}" aria-current="${x.id===m.id}"><span class="sub">${jd(x.date)}</span><b>${esc(x.title)}</b><span class="meta">${nm('projects',x.projectId)?`<span>${esc(nm('projects',x.projectId))}</span>`:''}${n?`<span>PDF ${n}件</span>`:''}</span></button>`}).join('')}</div>
  <article class="doc"><button class="txt back" data-act="back">‹ 一覧へ</button><p class="sub">${jd(m.date)}${nm('projects',m.projectId)?'・'+esc(nm('projects',m.projectId)):''}</p><h2>${esc(m.title)}</h2>${people(m)?`<p class="sub">参加者：${esc(people(m))}</p>`:''}
  <div class="acts"><button class="out w" data-act="edit" data-t="minute" data-id="${esc(m.id)}">編集</button><button class="out" data-act="copy" data-id="${esc(m.id)}">テキストをコピー</button></div>
  <div class="body">${m.body?esc(m.body):'<span class="sub">内容はまだ書かれていません</span>'}</div>
  <h3>PDF資料（${fs.length}）</h3>${fs.map(f=>`<div class="pdf" id="x-${esc(f.id)}"><i>PDF</i><button class="open" data-act="pdf" data-id="${esc(f.id)}">${esc(f.name)}<span class="meta">${size(f.size)}</span></button><button class="txt w" data-act="delpdf" data-id="${esc(f.id)}">削除</button></div>`).join('')}${pend.filter(x=>x.mid===m.id).map(x=>`<p class="none">${esc(x.name)} をアップロード中…</p>`).join('')}
  ${assets?`<div class="drop w"><button class="out" data-act="pick">PDFを選ぶ</button><span class="sub">ここにドラッグ、またはコピーしたファイルを貼り付け（1件${assets.maxMB}MBまで）</span></div>`:fs.length?'':'<p class="none">まだありません</p>'}
  <h3>この会議で出た項目（${its.length}）</h3>${its.map(i=>`<button class="row" data-act="edit" data-t="item" data-id="${esc(i.id)}"><span><span class="tag ${STAT[st(i)][1]}">${STAT[st(i)][0]}</span>${esc(i.text)}</span></button>`).join('')}
  ${get('projects',m.projectId)?`<form class="iadd w" data-act="qmin" id="f-qm-${esc(m.id)}"><select id="qs-${esc(m.id)}" aria-label="区分">${Object.entries(STAT).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('')}</select><input id="qm-${esc(m.id)}" value="${esc(S.qa['qm-'+m.id])}" placeholder="決まったこと・残った課題" aria-label="決まったこと・残った課題" autocomplete="off"><button class="txt">追加</button></form><p class="sub" style="margin-top:6px">「${esc(nm('projects',m.projectId))}」の概要にも入ります。</p>`:'<p class="sub">編集からプロジェクトを選ぶと、確定事項・確認事項をここから追加できます。</p>'}</article></div>`;
}
const PF=[['jobs','担当業務'],['skills','得意なこと'],['contact','連絡先'],['bio','ひとこと']];
const infos=m=>D.minfo.filter(x=>x.memberId===m.id).sort((a,b)=>a.at-b.at);
function vMembers(){
  if(!D.members.length)return empty('社員を追加しましょう','役割や担当業務などを、プロフィールとして書き足していけます。',qa('qa-member','qmember','例：山田 花子'));
  const m=get('members',S.mb);
  if(!m){
    const l=mems().filter(m=>hit(m.name,m.role||'',m.dept||'',...PF.map(([k])=>m[k]||''),...infos(m).map(x=>x.label+' '+x.text)));
    return l.length?`<div class="plist">${l.map(m=>`<button class="pcard mcard" id="mm-${esc(m.id)}" data-act="openmem" data-id="${esc(m.id)}">${av(m)}<span><h2>${esc(m.name)}</h2><span class="sub">${esc([m.dept,m.role].filter(Boolean).join('・')||'役割は未記入')}</span>${m.jobs?`<span class="pnote">${esc(m.jobs)}</span>`:''}</span></button>`).join('')}</div>`:'<p class="none">見つかりません</p>';
  }
  const ps=projs().filter(p=>(p.members||[]).includes(m.id));
  const row=(l,v,at)=>`<button class="pr" ${at}><span class="pl">${esc(l)}</span>${v?`<span class="pre">${esc(v)}</span>`:'<span class="sub">＋ 書き足す</span>'}</button>`;
  const ed=k=>`id="pf-${k}" data-act="edit" data-t="member" data-k="${k}" data-id="${esc(m.id)}"`;
  return`<button class="txt plback" data-act="mlist">‹ 社員一覧</button><article class="prof"><div class="pfh">${av(m,'l')}<div><h2>${esc(m.name)}</h2><p class="sub">${esc([m.dept,m.role].filter(Boolean).join('・'))}</p></div><button class="out w" data-act="edit" data-t="member" data-id="${esc(m.id)}">編集</button></div>
  ${row('部署',m.dept,ed('dept'))}${row('役割',m.role,ed('role'))}${PF.map(([k,l])=>row(l,m[k],ed(k))).join('')}${infos(m).map(x=>row(x.label,x.text,`id="in-${esc(x.id)}" data-act="edit" data-t="minfo" data-id="${esc(x.id)}"`)).join('')}
  <button class="pr" id="pf-pt" data-act="ptgo" data-id="${esc(m.id)}"><span class="pl">累計ポイント</span><span>${ptsOf(m.id)}<span class="sub">　グラフを見る</span></span></button>
  <button class="txt w" id="addinfo" data-act="new" data-t="minfo">＋ 項目を増やす</button>
  ${ps.length?`<div class="team" style="margin:18px 0 0"><span class="sub">参加プロジェクト</span>${ps.map(p=>`<button class="mchip" style="padding-inline:14px" id="mp-${esc(p.id)}" data-act="openproj" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>`:''}</article>`;
}
// ---- ポイント（会社全体で1週間に12ポイント。土曜の会議ごと。日曜〜金曜に入力した分も直前の土曜の分になる） ----
const WEEK=12;
const shift=(s,n)=>{const d=day(s);d.setDate(d.getDate()+n);return iso(d)};
const sat=s=>shift(s,-((day(s).getDay()+1)%7));
const sum=l=>l.reduce((a,x)=>a+(+x.pts||0),0);
const usedIn=w=>sum(D.points.filter(x=>sat(x.date)===w));
const ptsOf=id=>sum(D.points.filter(x=>x.memberId===id));
const slot=id=>{const i=mems().findIndex(m=>m.id===id);return i<8?`var(--s${i+1})`:'var(--s0)'};
let CH=null;
function chart(){
  const ms=mems().filter(m=>D.points.some(x=>x.memberId===m.id));
  if(!ms.length)return'<p class="none">ポイントを割り振ると、ここに折れ線グラフが伸びていきます。</p>';
  const t=sat(today()),all=[...new Set(D.points.map(x=>sat(x.date)))].sort(),span=S.pr==='all'?0:+S.pr;
  let from=shift(all[0],-7);if(span&&sat(shift(t,-span))>from)from=sat(shift(t,-span));
  const end=all.at(-1)>t?all.at(-1):t,ds=[...new Set([from,...all.filter(d=>d>from),end])];
  const W=Math.max(280,$('view').clientWidth-(mq.matches?0:48)),H=mq.matches?230:380,R=mq.matches?80:130,L=mq.matches?24:34,T=16,B=30;
  const lines=ms.map(m=>{const mine=D.points.filter(x=>x.memberId===m.id);return{m,v:ds.map(d=>sum(mine.filter(x=>sat(x.date)<=d)))}});
  const top=Math.max(4,...lines.map(l=>l.v.at(-1))),step=[1,2,5,10,20,50,100,200,500,1000].find(s=>top/s<=5)||2000,max=Math.ceil(top/step)*step;
  const days=Math.max(1,Math.round((day(end)-day(from))/864e5)),dx=d=>Math.round((day(d)-day(from))/864e5);
  const X=d=>L+dx(d)/days*(W-L-R),Y=v=>T+(1-v/max)*(H-T-B),sel=get('members',S.pm)&&S.pm;
  CH={W,ds,lines,X,Y,L,R,sel};
  const wks=Math.max(1,Math.round(days/7)),nt=Math.min(wks,W<520?3:5),ticks=[...new Set(Array.from({length:nt+1},(_,i)=>shift(from,7*Math.round(i*wks/nt))))];
  const lab=[...lines].sort((a,b)=>b.v.at(-1)-a.v.at(-1)).filter((l,i)=>sel?l.m.id===sel:i<8).map(l=>({l,y:Y(l.v.at(-1))}));
  for(let i=1;i<lab.length;i++)lab[i].y=Math.max(lab[i].y,lab[i-1].y+19);
  for(let i=lab.length-1,lim=H-B+4;i>=0;i--){lab[i].y=Math.min(lab[i].y,lim);lim=lab[i].y-19}
  const draw=[...lines].sort((a,b)=>(a.m.id===sel)-(b.m.id===sel));
  return`<div class="plot" id="plot"><svg id="svg" width="${W}" height="${H}" role="img" aria-label="社員ごとの累計ポイントの推移">${Array.from({length:Math.round(max/step)+1},(_,i)=>i*step).map(v=>`<line class="gr" x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}"></line><text x="${L-8}" y="${Y(v)+5}" text-anchor="end">${v}</text>`).join('')}${ticks.map(d=>`<text x="${X(d)}" y="${H-6}" text-anchor="middle">${day(d).getMonth()+1}/${day(d).getDate()}</text>`).join('')}${draw.map(({m,v})=>`<g class="ln${sel&&sel!==m.id?' dim':''}"><polyline points="${ds.map((d,i)=>X(d).toFixed(1)+','+Y(v[i]).toFixed(1)).join(' ')}" style="stroke:${slot(m.id)}"></polyline><circle cx="${X(end)}" cy="${Y(v.at(-1))}" r="4.5" style="fill:${slot(m.id)}"></circle></g>`).join('')}${lab.map(({l,y})=>`<path class="ld" d="M${W-R+7} ${Y(l.v.at(-1))}L${W-R+15} ${y}"></path><text class="lb" x="${W-R+19}" y="${y+5}">${esc([...l.m.name].slice(0,W<520?5:8).join(''))}</text>`).join('')}</svg></div>`;
}
function tip(e){
  const p=$('plot'),t=$('tip'),x=$('cross');if(!t)return;
  if(!CH||!p||!p.contains(e.target)){t.hidden=true;x.hidden=true;return}
  const b=p.getBoundingClientRect(),mx=e.clientX-b.left,i=CH.ds.reduce((a,d,i)=>Math.abs(CH.X(d)-mx)<Math.abs(CH.X(CH.ds[a])-mx)?i:a,0),d=CH.ds[i],cx=CH.X(d);
  const l=CH.lines.filter(l=>!CH.sel||l.m.id===CH.sel).map(l=>({m:l.m,v:l.v[i]})).sort((a,b)=>b.v-a.v);
  t.innerHTML=`<b>${jd(d)}</b>${l.slice(0,10).map(({m,v})=>`<span><i style="background:${slot(m.id)}"></i>${esc(m.name)}<em>${v}</em></span>`).join('')}${l.length>10?`<small>ほか${l.length-10}人</small>`:''}`;
  t.hidden=x.hidden=false;const o=p.offsetLeft;x.style.left=o+cx+'px';x.style.top=p.offsetTop+16+'px';x.style.height=p.offsetHeight-46+'px';
  t.style.top=p.offsetTop+16+'px';t.style.left=Math.max(0,cx>CH.W/2?o+cx-t.offsetWidth-12:o+cx+12)+'px';
}
function vPoints(){
  if(!D.members.length)return empty('社員を追加しましょう','社員を登録すると、毎週土曜の会議ごとに12ポイントを割り振れるようになります。',qa('qa-member','qmember','例：山田 花子'));
  const w=sat(today()),used=usedIn(w),left=Math.max(0,WEEK-used),dr=mems().reduce((a,m)=>a+(S.pd[m.id]||0),0),rest=left-dr;
  const rank=mems().filter(m=>hit(m.name,m.role||'',m.dept||'')).map(m=>({m,n:ptsOf(m.id),k:sum(D.points.filter(x=>x.memberId===m.id&&sat(x.date)===w))})).sort((a,b)=>b.n-a.n||a.m.at-b.m.at);
  const chip=(v,l)=>`<button class="chip" id="pr-${v}" data-act="prange" data-v="${v}" aria-pressed="${S.pr===v}">${l}</button>`;
  const hist=[...D.points].sort((a,b)=>b.at-a.at),big=hist.slice(0,30);
  return`<section class="wk"><div><p>${jd(w)}の会議分の残り</p><p class="big"><b>${Math.max(0,rest)}</b> / ${WEEK} ポイント</p></div><div class="dots" aria-hidden="true">${Array.from({length:WEEK},(_,i)=>`<i class="${i<used?'u':i<used+dr?'d':''}"></i>`).join('')}</div></section>
  <section class="gcard"><div class="gh"><h2>累計ポイントの推移</h2><div class="bar" style="margin:0">${chip('all','全期間')}${chip('90','90日')}${chip('30','30日')}${S.pm?`<button class="chip" id="pr-clear" data-act="pfocus" data-id="">全員を表示</button>`:''}</div></div>${chart()}<div id="cross" hidden></div><div id="tip" hidden></div></section>
  <section class="give"><h2>ポイントを割り振る</h2><p class="sub">＋で選んで、最後に「割り振る」を押します。名前を押すとその人の線だけ目立たせます。</p>${rank.map(({m,n,k})=>`<div class="gr_" id="g-${esc(m.id)}"><button class="gn" id="gn-${esc(m.id)}" data-act="pfocus" data-id="${esc(m.id)}" aria-pressed="${S.pm===m.id}"><i style="background:${slot(m.id)}"></i>${av(m,'s')}<span>${esc(m.name)}<span class="meta"><span>累計 ${n}</span><span>今回 ${k}</span></span></span></button><div class="stp w"><button id="mi-${esc(m.id)}" data-act="pstep" data-d="-1" data-id="${esc(m.id)}" aria-label="${esc(m.name)}を1減らす"${S.pd[m.id]?'':' disabled'}>−</button><output>${S.pd[m.id]||0}</output><button id="pl-${esc(m.id)}" data-act="pstep" data-d="1" data-id="${esc(m.id)}" aria-label="${esc(m.name)}を1増やす"${rest>0?'':' disabled'}>＋</button></div></div>`).join('')||'<p class="none">見つかりません</p>'}
  ${left?`<form class="qa w" data-act="qpoint" id="f-point"><input id="qa-pnote" value="${esc(S.qa['qa-pnote'])}" placeholder="理由（なくてもOK）" aria-label="理由" maxlength="200" autocomplete="off"><button class="pri" id="pgo"${dr>0&&rest>=0?'':' disabled'}>${dr?`${dr}ポイントを割り振る`:'割り振る'}</button></form>`:'<p class="none">今回の12ポイントはすべて割り振りました。次は${jd(shift(w,7))}に、また12ポイント使えます。</p>'}</section>
  ${hist.length?`<section class="ptd"><h3>割り振りの記録</h3>${big.map(x=>`<div class="hs" id="h-${esc(x.id)}"><span class="sub">${jd(sat(x.date))}</span><span>${esc(nm('members',x.memberId))}${x.note?`<span class="sub" style="display:block">${esc(x.note)}</span>`:''}</span><b>＋${esc(x.pts)}</b><button class="txt w" data-act="delpt" data-id="${esc(x.id)}">取り消す</button></div>`).join('')}${hist.length>30?`<p class="none">新しい30件を表示しています（全${hist.length}件）</p>`:''}</section>`:''}`;
}
const holder='t'+Math.random().toString(36).slice(2);
async function givePoints(note){
  const w=sat(today()),give=Object.entries(S.pd).filter(([id,n])=>n>0&&get('members',id)),n=give.reduce((a,[,v])=>a+v,0);
  if(!n||!db)return;
  // 同時に押されても12を超えないよう、週ごとに順番待ちしてから最新の合計を確かめる
  const lock=await db.doc('plock/'+w).acquire({holder,ttlMs:4000});
  if(!lock.acquired){toast('ほかの人が割り振り中です。数秒待ってからもう一度押してください');throw Error('busy')}
  const now=await db.collection('points').get(),u=sum(now.docs.map(x=>x.data()).filter(x=>sat(x.date)===w));
  if(u+n>WEEK){toast(`今回の残りは${Math.max(0,WEEK-u)}ポイントです。数を減らしてください`);throw Error('over')}
  const ids=await Promise.all(give.map(([memberId,pts])=>add('points',{memberId,pts,note,date:w})));
  S.pd={};render();toast(`${n}ポイントを割り振りました`,()=>Promise.all(ids.map(i=>write('points/'+i,'delete'))).catch(()=>{}));
}
const blank=()=>COLS.every(c=>!D[c].length);
const empty=(h,p,body)=>`<div class="empty"><h2>${h}</h2><p>${p}</p>${body}${blank()&&ready.size===COLS.length?'<button class="out w" data-act="sample">サンプルを入れて試してみる</button>':''}</div>`;

// 入力中の欄を壊さずに差分だけ反映する
function morph(o,n){
  if(o.nodeType===3){if(o.data!==n.data)o.data=n.data;return}
  for(const a of[...o.attributes])if(!n.hasAttribute(a.name))o.removeAttribute(a.name);
  for(const a of n.attributes)if(o.getAttribute(a.name)!==a.value)o.setAttribute(a.name,a.value);
  kids(o,n);
  if(o.type==='checkbox')o.checked=n.hasAttribute('checked');
  if(o.dataset.f)o.value=n.value;
}
function kids(o,n){
  let c=o.firstChild;const same=(a,b)=>a.nodeType===b.nodeType&&a.nodeName===b.nodeName&&(a.id||'')===(b.id||'');
  for(const x of[...n.childNodes]){
    if(c&&!same(c,x)&&x.id){let f=c.nextSibling;while(f&&!same(f,x))f=f.nextSibling;
      if(f){if(f.contains(document.activeElement))while(c!==f){const k=c.nextSibling;c.remove();c=k}else{o.insertBefore(f,c);c=f}}}
    if(c&&same(c,x)){morph(c,x);c=c.nextSibling}else o.insertBefore(x,c);
  }
  while(c){const k=c.nextSibling;c.remove();c=k}
}
const V={todo:['ToDo',vTodo,'＋ ToDoを追加','todo'],projects:['概要',vProjects,'＋ プロジェクトを追加','project'],minutes:['議事録',vMinutes,'＋ 議事録を書く','minute'],members:['社員',vMembers,'＋ 社員を追加','member'],points:['ポイント',vPoints,'','']};
function render(){
  const v=V[S.view];$('h').textContent=v[0];$('newbtn').textContent=v[2];
  $('newbtn').hidden=S.view==='points'||S.view==='projects'&&(!D.projects.length||!!get('projects',S.pid))||S.view==='members'&&!!get('members',S.mb);
  for(const k in V){const b=$('nav-'+k);k===S.view?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current')}
  $('n-todo').textContent=D.todos.filter(t=>!t.done).length||'';$('n-projects').textContent=D.projects.filter(p=>!p.archived).length||'';$('n-minutes').textContent=D.minutes.length||'';$('n-members').textContent=D.members.length||'';
  const dt=S.view==='projects'&&!!get('projects',S.pid)||S.view==='members'&&!!get('members',S.mb)||S.view==='minutes'&&S.on&&D.minutes.length>0;
  document.body.classList.toggle('dt',dt);document.body.classList.toggle('sr',S.sr||!!S.q);$('newbtn').setAttribute('aria-label',v[2].replace('＋ ',''));$('sb').setAttribute('aria-expanded',!!(S.sr||S.q));
  const smp=COLS.some(c=>D[c].some(x=>x.sample)),nt=$('note');
  const msg=dead||(slow?'データを確認できていません。表示が最新でない可能性があります。':'');
  nt.hidden=!msg&&!smp;nt.innerHTML=msg?esc(msg):'サンプルデータが入っています。<button id="clr" class="w" data-act="clear">サンプルを消す</button>';
  const t=document.createElement('template');
  t.innerHTML=ready.size===COLS.length||!blank()?v[1]():dead?'':'<p class="none">読み込み中…</p>';
  kids($('view'),t.content);
}
let raf;const soon=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(render);clearTimeout(soon.t);soon.t=setTimeout(render,120)};
function go(v,push=true){if(!V[v])v='todo';S.view=v;S.on=S.pick=false;if(push)BOARD.setView(v);render();top0();keep()}
const keep=()=>{try{localStorage.wb=JSON.stringify({who:S.who,done:S.done})}catch{}};

// ---- 入力フォーム ----
const FORM={
  todo:['ToDo',[['title','text','やること',1],['term','term','区分'],['memberId','member','担当'],['due','date','期限'],['projectId','project','プロジェクト'],['high','check','優先する'],['note','area','メモ']]],
  item:['項目',[['text','area','内容',1],['status','status','区分'],['projectId','project','プロジェクト',1],['ownerId','member','担当'],['due','date','決める期限'],['note','area','補足']]],
  minute:['議事録',[['title','text','会議名',1],['date','date','日付',1],['projectId','project','プロジェクト'],['people','people','参加者'],['guests','text','社外の参加者など'],['body','big','内容'],['_f','files','PDF資料']]],
  member:['社員',[['name','text','名前',1],['dept','text','部署'],['role','text','役割',0,'例：進行管理、チームリーダー'],['jobs','area','担当業務'],['skills','area','得意なこと'],['contact','text','連絡先',0,'例：内線番号、チャット名'],['bio','area','ひとこと']]],
  ptodo:['プロジェクトToDo',[['title','text','やること',1],['memberId','member','担当'],['due','date','期限'],['high','check','優先する'],['note','area','メモ']]],
  minfo:['プロフィール項目',[['label','text','項目名',1,'例：資格、出社日、趣味'],['text','area','内容',1]]],
  project:['プロジェクト',[['name','text','プロジェクト名',1],['note','area','説明'],['members','people','主要メンバー'],['archived','check','終了したプロジェクトにする']]]};
let ffiles=[];
function field([k,t,l,r,ph],v){
  const id='fd-'+k,a=`id="${id}" name="${k}"${r?' required':''}`,w=x=>`<label class="f"><span>${l}${r?'（必須）':''}</span>${x}</label>`;
  if(t==='text')return w(`<input ${a} value="${esc(v)}"${ph?` placeholder="${ph}"`:''} maxlength="300" autocomplete="off">`);
  if(t==='date')return w(`<input type="date" ${a} value="${esc(v)}">`);
  if(t==='area'||t==='big')return w(`<textarea ${a}${t==='big'?' class="big"':''}>${esc(v)}</textarea>`);
  if(t==='member')return w(`<select ${a}>${opts(mems(),v,'担当なし')}</select>`);
  if(t==='project')return w(`<select ${a}>${opts(projs(),v,r?'選んでください':'なし')}</select>`);
  if(t==='term')return`<fieldset class="f"><legend>${l}</legend><div>${Object.entries(TERM).map(([s,x])=>`<label class="ck"><input type="radio" name="term" id="tm-${s}" value="${s}"${s===(v==='long'?'long':'week')?' checked':''}>${x}</label>`).join('')}</div></fieldset>`;
  if(t==='status')return w(`<select ${a}>${Object.entries(STAT).map(([s,x])=>`<option value="${s}"${s===st({status:v})?' selected':''}>${x[0]}</option>`).join('')}</select>`);
  if(t==='check')return`<label class="ck"><input type="checkbox" ${a}${v?' checked':''}>${l}</label>`;
  if(t==='people')return D.members.length?`<fieldset class="f"><legend>${l}</legend><div>${mems().map(m=>`<label class="ck"><input type="checkbox" name="people" id="pp-${esc(m.id)}" value="${esc(m.id)}"${(v||[]).includes(m.id)?' checked':''}>${esc(m.name)}</label>`).join('')}</div></fieldset>`:'';
  if(t==='files')return assets&&!S.draft.id?w('<input type="file" id="fd-files" accept="application/pdf,.pdf" multiple>'):'';
}
function form(type,id,vals,focus){
  const [name,all]=FORM[type],fs=all.filter(f=>!(vals.status==='memo'&&/^(ownerId|due|note)$/.test(f[0])));S.draft={type,id,vals};ffiles=[];
  const out=[];for(let i=0;i<fs.length;i++){const n=fs[i+1],pair=n&&/member|date|project|status/.test(fs[i][1])&&/member|date|project|status/.test(n[1]);
    if(pair){out.push(`<div class="two">${field(fs[i],vals[fs[i][0]])}${field(n,vals[n[0]])}</div>`);i++}else out.push(field(fs[i],vals[fs[i][0]]))}
  $('form').innerHTML=`<h2 id="ft">${name}を${id?'編集':'追加'}</h2>${out.join('')}<div class="end">${id?'<button type="button" class="del" data-act="delform">削除</button>':''}<button type="button" class="out" data-act="cancel">キャンセル</button><button class="pri">保存</button></div>`;
  if(!$('dlg').open)$('dlg').showModal();
  if(focus)$('fd-'+focus)?.focus();else if(!id)$('form').querySelector('input,textarea')?.focus();
}
const readForm=()=>{const v={};for(const[k,t]of FORM[S.draft.type][1]){if(t==='files')continue;if(t==='people'){v[k]=[...document.querySelectorAll('#form [name=people]:checked')].map(x=>x.value);continue}if(t==='term'){v[k]=document.querySelector('#form [name=term]:checked').value;continue}const e=$('fd-'+k);if(!e)continue;v[k]=t==='check'?e.checked:e.value.trim()}return v};
const closeForm=()=>{S.draft=null;$('dlg').close()};
const defaults=t=>({todo:{memberId:mq.matches&&S.view==='todo'?mwho().replace(/^none$/,''):S.who,projectId:S.proj,term:'week'},item:{status:'open',projectId:S.pid||projs()[0]?.id},minute:{date:today(),projectId:S.proj},member:{},project:{},minfo:{}})[t];
async function saveForm(){
  const{type,id}=S.draft,v=readForm(),c=COL[type],files=ffiles,b=$('form').querySelector('.pri');
  const old=id&&get(c,id);
  if(type==='item')v.fixedOn=v.status==='fixed'?(old?.fixedOn||today()):'';
  if(type==='minfo'&&!id)v.memberId=S.mb;
  b.disabled=true;
  try{
    if(id){const ch=Object.fromEntries(Object.entries(v).filter(([k,x])=>JSON.stringify(x)!==JSON.stringify(old?.[k]??(typeof x==='boolean'?false:Array.isArray(x)?[]:''))));if(Object.keys(ch).length)await upd(c,id,ch)}
    else{const n=await add(c,type==='todo'?{...v,done:false}:v);
      if(type==='minute'){S.mid=n;S.proj&&S.proj!==v.projectId&&(S.proj='');S.on=true;upload(files,n)}
      if(type==='project'){S.pid=n;S.ban={}}
      if(type==='project'&&S.view!=='projects'){closeForm();S.view='projects';go('projects');return}
      if(type==='member'&&S.view!=='todo'){S.mb=n;closeForm();go('members');return}}
    closeForm();render();
  }catch{b.disabled=false}
}
function delForm(){
  const{type,id}=S.draft,c=COL[type],rows=[[c,id]];let m=FORM[type][0]+'を削除しました';
  if(type==='project'){const l=['items','ptodos'].flatMap(c=>D[c].filter(i=>i.projectId===id).map(i=>[c,i.id]));rows.push(...l);if(l.length)m=`プロジェクトと中の${l.length}件を削除しました`}
  if(type==='minute')pdfs(id).forEach(f=>rows.push(['files',f.id]));
  if(type==='member'){infos({id}).forEach(x=>rows.push(['minfo',x.id]));D.points.filter(x=>x.memberId===id).forEach(x=>rows.push(['points',x.id]))}
  if(type==='member'&&D.todos.some(t=>t.memberId===id))m='社員を削除しました。ToDoは「担当なし」に残っています';
  closeForm();del(rows,m).catch(()=>{});S.on=false;
}

// ---- PDF ----
async function upload(list,mid){
  const fs=[...list];if(!fs.length)return;
  if(!assets)return toast('この画面ではPDFを追加できません。編集できる権限が必要です');
  for(const f of fs){
    if(f.type!=='application/pdf'&&!/\.pdf$/i.test(f.name)){toast(`${f.name} はPDFではないため追加できません`);continue}
    if(f.size>assets.maxMB*1048576){toast(`${f.name} は${assets.maxMB}MBを超えているため追加できません`);continue}
    const p={mid,name:f.name};pend.push(p);render();
    try{const r=await assets.upload(f,{type:'application/pdf'});await add('files',{minuteId:mid,assetId:r.id,name:f.name||'資料.pdf',size:r.sizeBytes})}
    catch(e){toast(e.code==='unsupported_type'?e.message:e.code==='resource-exhausted'?why(e):`${f.name} をアップロードできませんでした`)}
    pend=pend.filter(x=>x!==p);render();
  }
}
let pv={},lib;
const script=()=>lib||=new Promise((ok,no)=>{const s=document.createElement('script');s.src='pdfjs/pdf.min.js';s.onload=()=>{pdfjsLib.GlobalWorkerOptions.workerSrc='pdfjs/pdf.worker.min.js';ok()};s.onerror=()=>{lib=null;no(Error())};document.head.append(s)});
let maps;
class JaMaps{ // 日本語PDFの文字対応表
  async fetch({name}){maps||=fetch('pdfjs/cmaps-ja.json').then(r=>r.json());const b=(await maps)[name];if(!b)throw Error(name);return{cMapData:Uint8Array.from(atob(b),c=>c.charCodeAt(0)),compressionType:1}}
}
async function openPdf(f){
  closePdf();const me=pv={f,z:1};$('pvn').textContent=f.name;$('pvs').hidden=!downloads;$('pages').innerHTML='<p>読み込み中…</p>';$('pv').showModal();
  try{
    const [data]=await Promise.all([assets.read(f.assetId,p=>{const e=$('pages').querySelector('p');if(e&&pv===me)e.textContent=`読み込み中… ${Math.round(p*100)}%`}),script()]);if(pv!==me)return;const task=me.task=pdfjsLib.getDocument({data,CMapReaderFactory:JaMaps,useWorkerFetch:false,isEvalSupported:false});
    const doc=await task.promise;if(pv!==me)return;me.doc=doc;await layout();
  }catch(e){if(pv===me)$('pages').innerHTML=`<p>${e?.name==='PasswordException'?'パスワード付きのPDFはここでは表示できません。保存してから開いてください。':'PDFを表示できませんでした。'}</p>`}
}
async function layout(){
  const me=pv,box=$('pages');me.io?.disconnect();if(!me.doc)return;
  const first=(await me.doc.getPage(1)).getViewport({scale:1});if(pv!==me)return;
  const w=Math.max(200,(box.clientWidth-28)*me.z),run=me.run={};
  box.innerHTML=Array.from({length:me.doc.numPages},(_,i)=>`<div data-n="${i+1}" style="width:${w}px;height:${w*first.height/first.width}px"></div>`).join('');
  me.io=new IntersectionObserver(es=>es.forEach(async e=>{
    if(!e.isIntersecting)return;me.io.unobserve(e.target);
    const pg=await me.doc.getPage(+e.target.dataset.n),b=pg.getViewport({scale:1});if(me.run!==run)return;
    const vp=pg.getViewport({scale:w/b.width*Math.min(2,devicePixelRatio||1)}),c=document.createElement('canvas');
    c.width=vp.width;c.height=vp.height;e.target.style.height=w*b.height/b.width+'px';e.target.replaceChildren(c);
    pg.render({canvasContext:c.getContext('2d'),viewport:vp}).promise.catch(()=>{});
  }),{root:box,rootMargin:'600px'});
  box.querySelectorAll('div').forEach(d=>me.io.observe(d));
}
function closePdf(){pv.io?.disconnect();pv.task?.destroy?.();pv={};if($('pv').open)$('pv').close();$('pages').innerHTML=''}
async function savePdf(){
  const f=pv.f;try{const b=new Blob([await assets.read(f.assetId)],{type:'application/pdf'});await downloads.save({filename:/\.pdf$/i.test(f.name)?f.name:f.name+'.pdf',data:b})}
  catch(e){if(e?.code!=='declined')toast('保存できませんでした。もう一度お試しください')}
}

// ---- サンプル（ボタンを押したときだけ） ----
async function sample(){
  const n=Date.now(),L=[],id={};let k=0;
  const p=(key,c,d)=>{const r=db.collection(c).doc();id[key]=r.id;L.push([`${c}/${r.id}`,{...d,at:n+k++,sample:true}])};
  p('a','members',{name:'佐藤 美咲',dept:'企画部',role:'進行管理',jobs:'サイト刷新の全体進行\n展示会の予算管理',skills:'スケジュール作り、議事録',contact:'内線 101',bio:'困ったら早めに声をかけてください。'});p('b','members',{name:'鈴木 健太',dept:'制作部',role:'デザイナー',jobs:'Webと印刷物のデザイン'});p('c','members',{name:'高橋 葵',dept:'営業部',role:'営業リーダー',jobs:'取引先との窓口'});
  p('w','projects',{name:'コーポレートサイト刷新',note:'会社サイトの全面リニューアル。ページを絞って、導入事例が伝わるサイトにする。',members:[id.a,id.b]});p('e','projects',{name:'春の展示会',note:'春の展示会へのブース出展準備。',members:[id.a,id.c]});
  const T=(m,title,due,pr,o)=>p('t'+k,'todos',{title,memberId:id[m],projectId:id[pr]||'',due,term:'week',done:false,high:false,note:'',...o});
  T('a','サイト構成案をまとめる',plus(1),'w',{high:true});T('a','展示会の予算表を更新',plus(20),'e',{term:'long'});T('a','会議室を予約',plus(-2),'w',{done:true,doneAt:n});
  T('b','トップページのデザイン案を2つ作る',plus(3),'w');T('b','ブースのパネル入稿データを確認',plus(-1),'e',{high:true});
  T('c','取引先3社へ掲載許可の連絡',plus(0),'w');T('c','招待状の送付先リストを作る',plus(18),'e',{term:'long'});T('b','写真素材の整理ルールを決める','','w',{term:'long'});
  p('m1','minutes',{title:'サイト刷新 定例会議',date:plus(-3),projectId:id.w,people:[id.a,id.b,id.c],guests:'',body:'■ 話したこと\n・ページ数は今の30から15程度に絞る\n・導入事例を目立つ場所に置きたい\n\n■ 次回まで\n・佐藤：構成案\n・鈴木：トップのデザイン案2つ'});
  p('m2','minutes',{title:'展示会キックオフ',date:plus(-10),projectId:id.e,people:[id.a,id.c],guests:'会場担当者',body:'出展の目的と当日の役割を確認。\n配布物は次回までに決める。'});
  const P=(pr,title,o)=>p('q'+k,'ptodos',{title,projectId:id[pr],memberId:'',due:'',done:false,high:false,note:'',...o});
  P('w','全ページの原稿をそろえる',{due:plus(14)});P('w','スマホでの表示を確認する',{memberId:id.b});P('e','当日の持ち物リストを作る',{memberId:id.c,due:plus(12)});
  p('nf','minfo',{memberId:id.a,label:'出社日',text:'火・木'});
  [[-42,5,3,4],[-35,2,6,3],[-28,6,2,2],[-21,3,4,5],[-14,7,3,0],[-7,2,5,5]].forEach(([d,...v])=>v.forEach((n,j)=>n&&p('pt'+k,'points',{memberId:id['abc'[j]],pts:n,date:shift(sat(today()),d),note:''})));
  p('ptn','points',{memberId:id.b,pts:3,date:sat(today()),note:'デザイン案を早めに出してくれた'});
  const I=(pr,status,text,o)=>p('i'+k,'items',{projectId:id[pr],status,text,note:'',ownerId:'',due:'',fixedOn:status==='fixed'?plus(-3):'',...o});
  I('w','fixed','ページ数は15程度にする',{minuteId:id.m1,ownerId:id.a});I('w','fixed','メインカラーは今のロゴに合わせる',{ownerId:id.b});
  I('w','open','公開日をいつにするか',{due:plus(4),ownerId:id.a,note:'展示会の前に出したい'});I('w','open','ブログを残すかどうか',{minuteId:id.m1});I('w','open','導入事例の掲載許可',{ownerId:id.c,due:plus(6)});
  I('e','fixed','ブースは2小間で出展',{ownerId:id.c,fixedOn:plus(-10)});I('e','open','配布ノベルティの種類',{due:plus(9)});
  I('w','memo','参考にしたいサイトは次の定例で持ち寄る');I('e','memo','昨年は午後に来場が集中した');
  for(let i=0;i<L.length;i+=5)await Promise.all(L.slice(i,i+5).map(([path,d])=>write(path,'set',d)));
}
async function clearSample(){
  const rows=COLS.flatMap(c=>D[c].filter(x=>x.sample).map(x=>[c,x.id]));
  for(const c of['items','ptodos'])D[c].filter(i=>!i.sample&&get('projects',i.projectId)?.sample).forEach(i=>rows.push([c,i.id]));
  for(const c of['minfo','points'])D[c].filter(x=>!x.sample&&get('members',x.memberId)?.sample).forEach(x=>rows.push([c,x.id]));
  D.files.filter(f=>D.minutes.some(m=>m.sample&&m.id===f.minuteId)).forEach(f=>rows.push(['files',f.id]));
  await del(rows,'サンプルを消しました');
}

// ---- 操作 ----
const A={
  go:e=>{if(e.dataset.v==='projects')S.pid='';if(e.dataset.v==='members')S.mb='';go(e.dataset.v)},new:e=>form(e.dataset.t,'',defaults(e.dataset.t)),newmain:()=>form(V[S.view][3],'',defaults(V[S.view][3])),
  edit:e=>{const x=get(COL[e.dataset.t],e.dataset.id);if(x&&!document.body.classList.contains('ro'))form(e.dataset.t,x.id,{...x},e.dataset.k)},
  cancel:closeForm,delform:delForm,undo:()=>{const u=undoFn;endFn=null;hideToast();u?.()},
  chip:e=>{const{k,v}=e.dataset;S[k]=S[k]===v?'':v;render()},tdone:()=>{S.done=!S.done;keep();render()},
  proj:e=>{const p=get('projects',e.dataset.id);S.pid=p.id;S.ban={};S.pick=false;if(S.q&&!ofP(p).some(itHit)&&!D.ptodos.some(t=>t.projectId===p.id&&hit(t.title)))S.q=$('q').value='';render();top0()},
  plist:()=>{S.pid='';S.pick=false;render();top0()},ban:e=>{const k=e.dataset.k;S.ban[k]=e.getAttribute('aria-expanded')!=='true';if(!S.ban[k]&&S.q)S.q=$('q').value='';render()},
  pdone:()=>{S.pdone=!S.pdone;render()},mlist:()=>{S.mb='';render();top0()},openmem:e=>{S.mb=e.dataset.id;S.q=$('q').value='';go('members')},openproj:e=>{S.pid=e.dataset.id;S.ban={};S.q=$('q').value='';go('projects')},
  pstep:e=>{const{id,d}=e.dataset;S.pd[id]=Math.max(0,(S.pd[id]||0)+ +d);render()},prange:e=>{S.pr=e.dataset.v;render()},pfocus:e=>{S.pm=S.pm===e.dataset.id?'':e.dataset.id;render()},
  delpt:e=>del([['points',e.dataset.id]],'割り振りを取り消しました').catch(()=>{}),ptgo:e=>{S.pm=e.dataset.id;S.q=$('q').value='';go('points')},
  mwho:e=>{S.mw=e.dataset.id;render()},up:()=>({projects:A.plist,members:A.mlist,minutes:A.back})[S.view]?.(),
  search:()=>{S.sr=!(S.sr||S.q);if(!S.sr)S.q=$('q').value='';render();if(S.sr)$('q').focus()},
  pickm:()=>{S.pick=!S.pick;render()},mem:e=>{const p=get('projects',S.pid),i=e.dataset.id,l=p.members||[];upd('projects',p.id,{members:l.includes(i)?l.filter(x=>x!==i):[...l,i]}).catch(()=>{})},
  move:e=>{const i=get('items',e.dataset.id),s=e.dataset.s,o={status:i.status,fixedOn:i.fixedOn||''};upd('items',i.id,{status:s,fixedOn:s==='fixed'?today():''}).then(()=>toast(`「${STAT[s][0]}」に移しました`,()=>upd('items',i.id,o).catch(()=>{}))).catch(()=>{})},
  openmin:e=>{S.mid=e.dataset.id;const m=get('minutes',S.mid);if(S.view!=='minutes'){S.q=$('q').value='';if(S.proj&&S.proj!==m.projectId)S.proj='';go('minutes')}S.on=true;render();if(innerWidth<760)top0()},
  back:()=>{S.on=false;render();top0()},pick:()=>$('file').click(),pdf:e=>openPdf(get('files',e.dataset.id)),
  delpdf:e=>del([['files',e.dataset.id]],'PDFを削除しました').catch(()=>{}),
  pvclose:closePdf,savepdf:savePdf,zoom:e=>{pv.z=Math.min(3,Math.max(.5,(pv.z||1)+.25*e.dataset.d));layout()},
  copy:async e=>{const m=get('minutes',e.dataset.id),its=D.items.filter(i=>i.minuteId===m.id);const t=[m.title,jd(m.date)+(nm('projects',m.projectId)?'　'+nm('projects',m.projectId):''),people(m)&&'参加者：'+people(m),'',m.body,its.length?'\n■ 項目\n'+its.map(i=>`・【${STAT[st(i)][0]}】${i.text}`).join('\n'):''].filter(x=>x!==undefined&&x!==false).join('\n');try{await navigator.clipboard.writeText(t);toast('コピーしました')}catch{toast('コピーできませんでした')}},
  sample:e=>{e.disabled=true;sample().catch(()=>{e.disabled=false})},clear:()=>clearSample().catch(()=>{})
};
document.addEventListener('click',e=>{const b=e.target.closest('button[data-act]');if(b)A[b.dataset.act]?.(b)});
document.addEventListener('change',e=>{const t=e.target;
  if(t.dataset.act==='check'){const c=COL[t.dataset.t],id=t.dataset.id;upd(c,id,{done:t.checked,doneAt:t.checked?Date.now():0}).then(()=>{if(t.checked){toast('完了にしました',()=>upd(c,id,{done:false,doneAt:0}).catch(()=>{}))}}).catch(render)}
  else if(t.dataset.f){S[t.dataset.f]=t.value;keep();render()}
  else if(t.id==='file'){const m=curMin();if(m)upload([...t.files],m.id);t.value=''}
  else if(t.id==='fd-files')ffiles=[...t.files];
  if(S.draft&&t.closest('#form'))S.draft.vals=readForm()});
document.addEventListener('input',e=>{const t=e.target;if(t.id==='q'){S.q=t.value.trim();render()}else if(/^q[am]-/.test(t.id))S.qa[t.id]=t.value;else if(S.draft&&t.closest('#form'))S.draft.vals=readForm()});
document.addEventListener('submit',e=>{e.preventDefault();const f=e.target;if(f.id==='form')return saveForm();
  const i=f.querySelector('input,textarea'),v=i.value.trim();
  if(f.dataset.act==='qpoint'){const b=$('pgo');if(b.disabled)return;b.disabled=true;givePoints(v).then(()=>{i.value='';delete S.qa[i.id]}).catch(e=>{if(e.code)toast(why(e))}).finally(render);return}
  if(!v)return;
  const w={qmember:()=>add('members',{name:v,role:''}),qproject:()=>add('projects',{name:v,note:''}).then(id=>{S.pid=id;S.ban={};render()}),
    qtodo:()=>add('todos',{title:v,term:i.id.split('-')[2],memberId:i.id.split('-').slice(3).join('-'),projectId:S.proj,due:'',done:false,high:false,note:''}),
    qptodo:()=>add('ptodos',{title:v,projectId:i.id.slice(5),memberId:'',due:'',done:false,high:false,note:''}),
    qitem:()=>{const[,s,p]=i.id.match(/^qa-i-(\w+?)-(.+)$/);return add('items',{text:v,status:s,projectId:p,ownerId:'',due:'',note:'',fixedOn:s==='fixed'?today():''})},
    qmin:()=>{const m=get('minutes',i.id.slice(3)),s=f.querySelector('select').value;return add('items',{text:v,status:s,projectId:m.projectId,minuteId:m.id,ownerId:'',due:'',note:'',fixedOn:s==='fixed'?today():''})}}[f.dataset.act];
  i.value='';delete S.qa[i.id];w().catch(()=>{if(!i.value){i.value=v;S.qa[i.id]=v}})});
$('dlg').addEventListener('cancel',()=>{S.draft=null});
$('pv').addEventListener('cancel',e=>{e.preventDefault();closePdf()});
const dropOk=e=>S.view==='minutes'&&assets&&!$('dlg').open&&[...(e.dataTransfer?.types||[])].includes('Files');
document.addEventListener('dragover',e=>{if([...(e.dataTransfer?.types||[])].includes('Files')&&!e.target.closest?.('input[type=file]')){e.preventDefault();$('view').classList.toggle('over',!!dropOk(e))}});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('view').classList.remove('over')});
document.addEventListener('drop',e=>{if(e.target.closest?.('input[type=file]'))return;e.preventDefault();$('view').classList.remove('over');const m=curMin();if(dropOk(e)&&m)upload([...e.dataTransfer.files],m.id)});
document.addEventListener('paste',e=>{const fs=[...(e.clipboardData?.files||[])];if(!fs.length||S.view!=='minutes'||$('dlg').open)return;const m=curMin();if(m){e.preventDefault();upload(fs,m.id)}});
// スマホ：指での拡大縮小と、下に引っぱる更新を止める
for(const t of['gesturestart','gesturechange'])document.addEventListener(t,e=>e.preventDefault(),{passive:false});
let ty=0,tx=0;
document.addEventListener('touchstart',e=>{ty=e.touches[0].clientY;tx=e.touches[0].clientX},{passive:true});
document.addEventListener('touchmove',e=>{
  if(!e.cancelable)return;
  if(e.touches.length>1)return e.preventDefault();
  const y=e.touches[0].clientY-ty,x=e.touches[0].clientX-tx;if(y<=0||Math.abs(x)>y)return;
  for(let n=e.target;n&&n.nodeType===1;n=n.parentElement)if(n.scrollTop>0)return;
  e.preventDefault();
},{passive:false});
mq.addEventListener('change',()=>render());
document.addEventListener('pointermove',tip);document.addEventListener('pointerdown',tip);
let rz;addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(()=>{if(S.view==='points')render()},120)});
addEventListener('hashchange',()=>{const v=BOARD.getView();if(V[v]&&v!==S.view)go(v,false)});

// ---- 起動 ----
function start(d={}){
  try{Object.assign(S,JSON.parse(localStorage.wb||'{}'),{pid:''})}catch{}
  const h=BOARD.getView();if(V[h])S.view=h;BOARD.setView(S.view);
  for(const k of['view','pid','mid','q','who','proj','due','done','qa','on','ban','mb','pdone','pd','pm','pr','mw'])if(k in d)S[k]=d[k];
  $('q').value=S.q;render();
  let dr=d.draft;
  window.claude?.hot?.snapshot(()=>({view:S.view,pid:S.pid,mid:S.mid,q:S.q,who:S.who,proj:S.proj,due:S.due,done:S.done,qa:S.qa,on:S.on,ban:S.ban,mb:S.mb,pdone:S.pdone,pd:S.pd,pm:S.pm,pr:S.pr,mw:S.mw,draft:S.draft||dr}));
  (async()=>{
    if(BOARD.msg){dead=BOARD.msg;$('newbtn').disabled=true;document.body.classList.add('ro');return render()}
    let tm=setTimeout(()=>{slow=true;render()},10000);
    claude.use('assets').then(a=>{assets=a;soon()}).catch(()=>{});claude.use('downloads').then(x=>{downloads=x}).catch(()=>{});
    claude.use('user').then(async u=>{if(u&&await u.can('data.write')===false)document.body.classList.add('ro')}).catch(()=>{});
    db=await claude.use('db').catch(()=>null);
    if(!db){clearTimeout(tm);slow=false;dead='データに接続できませんでした。通信を確認して、ページを開き直してください。';return render()}
    for(const c of COLS)db.collection(c).onSnapshot(s=>{
      D[c]=s.docs.map(x=>({...x.data(),id:x.id}));
      if(!s.metadata.fromCache)ready.add(c);
      if(ready.size===COLS.length){clearTimeout(tm);slow=false;if(dr){const x=dr;dr=null;if(!$('dlg').open)form(x.type,x.id,x.vals)}}
      if(S.who&&ready.has('members')&&!get('members',S.who))S.who='';
      if(S.proj&&ready.has('projects')&&!get('projects',S.proj))S.proj='';
      soon();
    },()=>{clearTimeout(tm);slow=false;dead='データとの接続が切れました。ページを開き直してください。';render()});
  })();
}
window.claude?.hot?.ready?window.claude.hot.ready(start):start(window.claude?.hot?.data??{});
}
