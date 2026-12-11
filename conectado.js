'use strict';
const ConnectCore = {
  escape: value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  phone(value) {
    const phone = value.trim().replace(/[\s().-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Informe o telefone com DDI. Exemplo: +5511999999999.');
    return phone;
  },
  name(value) {
    const name = String(value || '').trim();
    if (!name || name.length > 120) throw new Error('Informe um nome de até 120 caracteres.');
    return name;
  },
  isAdmin(memberships, tournamentId) { return memberships.some(m => m.role === 'admin' && m.tournament_id === tournamentId); }
};
if (typeof module !== 'undefined') module.exports = ConnectCore;
if (typeof document !== 'undefined') startConnectedApp();

function startConnectedApp() {
 const $ = s => document.querySelector(s), esc = ConnectCore.escape;
 const empty = () => ({categories:[],teams:[],players:[],courts:[],matches:[],results:[],announcements:[],lineup_sheets:[]});
 let db, user = null, memberships = [], tournaments = [], data = empty(), selected = '', tab = 'overview', generation = 0;
 const message = (text, error=false) => { $('#feedback').textContent=text; $('#feedback').className=error?'error':'success'; };
 const isAdmin = () => ConnectCore.isAdmin(memberships,selected);
 const nameOf = (list,id) => list.find(x=>x.id===id)?.name || 'A definir';
 const activeTournament = () => tournaments.find(t=>t.id===selected);
 function errorMessage(error) {
   if(error.code==='23505') return 'Já existe um cadastro com este nome ou código.';
   if(error.code==='42501') return 'Sua conta não tem permissão para esta operação.';
   if(error.code==='23503') return 'O cadastro relacionado não está disponível. Atualize os dados e tente novamente.';
   if(error.code==='23514') return 'Os dados não atendem às regras do cadastro.';
   return error.message || 'Não foi possível concluir. Verifique sua conexão e tente novamente.';
 }
 async function query(q) { const {data,error}=await q; if(error) throw error; return data; }
 async function rows(table,filter) {
   const result=[];
   for(let from=0;;from+=500) {
     let q=db.from(table).select('*').order('id').range(from,from+499);
     if(filter) q=filter(q);
     const page=await query(q); result.push(...page); if(page.length<500) return result;
   }
 }
 function clearPrivate() { generation++; data=empty(); memberships=[]; tournaments=[]; selected=''; $('#content').replaceChildren(); $('#tabs').hidden=true; $('#tournament').replaceChildren(); $('#tournament').disabled=true; }
 function renderSession() {
   $('#access').hidden=!!user; $('#session').hidden=!user;
   $('#identityView').textContent=user ? user.email || user.phone || 'Conta autenticada' : '';
   $('#roleView').textContent=isAdmin()?'Administrador deste torneio':memberships.some(m=>m.tournament_id===selected&&m.role==='captain')?'Capitão de equipe':'Conta sem função atribuída neste torneio';
 }
 async function load() {
   const request=++generation;
   $('#connection').textContent='Atualizando…'; $('#refresh').disabled=true;
   try {
     const [ts,ms]=await Promise.all([rows('tournaments'),user?rows('memberships'):Promise.resolve([])]);
     if(request!==generation)return;
     tournaments=ts;memberships=ms; if(!ts.some(t=>t.id===selected)) selected=ts[0]?.id||'';
     $('#tournament').innerHTML=ts.length?ts.map(t=>`<option value="${esc(t.id)}" ${t.id===selected?'selected':''}>${esc(t.name)}${t.status==='draft'?' · preparação':''}</option>`).join(''):'<option>Nenhum torneio disponível</option>';
     $('#tournament').disabled=!ts.length;
     let next=empty();
     if(selected) {
       const scoped=q=>q.eq('tournament_id',selected);
       const keys=['categories','teams','courts','matches','announcements'];
       const values=await Promise.all(keys.map(t=>rows(t,scoped)));
       keys.forEach((t,i)=>next[t]=values[i]);
       // Related collections are filtered by RLS, then by the selected tournament.
       const [ps,ss,rs]=await Promise.all([rows('players'),rows('lineup_sheets'),rows('results')]);
       const teamIds=new Set(next.teams.map(t=>t.id)),matchIds=new Set(next.matches.map(m=>m.id));
       next.players=ps.filter(p=>teamIds.has(p.team_id)); next.lineup_sheets=ss.filter(s=>matchIds.has(s.match_id)); next.results=rs.filter(r=>matchIds.has(r.match_id));
     }
     if(request!==generation)return; data=next; renderSession();render();$('#connection').textContent='Banco conectado';
   } catch(error) {
     if(request!==generation)return; data=empty();$('#content').textContent='Não foi possível carregar os dados. Tente atualizar.';$('#tabs').hidden=true;$('#connection').textContent='Falha na conexão';message(errorMessage(error),true);
   } finally { if(request===generation) $('#refresh').disabled=false; }
 }
 function options(items,placeholder='Selecionar') {return `<option value="">${placeholder}</option>`+items.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');}
 const field=(label,name,type='text')=>`<label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" type="${type}" maxlength="120" required>`;
 const select=(label,name,items)=>`<label for="f-${name}">${label}</label><select id="f-${name}" name="${name}" required>${options(items)}</select>`;
 const form=(kind,title,fields)=>`<section class="card"><h3>${title}</h3><form data-create="${kind}">${fields}<button class="primary">Salvar</button></form></section>`;
 function overview() {
   return `<div class="grid"><section class="card"><h2>${esc(activeTournament().name)}</h2><p>${data.teams.length} equipes · ${data.players.length} jogadores · ${data.matches.length} confrontos</p><p class="muted">${activeTournament().status==='draft'?'Em preparação: visível apenas para os administradores autorizados.':'Torneio disponível para consulta.'}</p></section><section class="card"><h2>Informações gerais</h2>${data.announcements.length?data.announcements.map(a=>`<article><h3>${esc(a.title)} ${!a.published?'<span class="badge">Rascunho</span>':''}</h3><p style="white-space:pre-wrap">${esc(a.body)}</p></article>`).join(''):'<p class="muted">Nenhum aviso publicado.</p>'}</section></div>`;
 }
 function teamsPage() {
   return `<h2>Equipes e jogadores</h2><div class="grid">${data.teams.map(t=>`<section class="card"><h3>${esc(t.name)}</h3><p class="muted">${esc(nameOf(data.categories,t.category_id))}</p><ul>${data.players.filter(p=>p.team_id===t.id).map(p=>`<li>${esc(p.display_name)}${!p.active?' · inativo':''}</li>`).join('')}</ul>${!data.players.some(p=>p.team_id===t.id)?'<p>Nenhum jogador cadastrado.</p>':''}</section>`).join('')||'<p>Nenhuma equipe cadastrada.</p>'}</div>`;
 }
 function schedule() {
   return '<h2>Agenda de confrontos</h2><p class="muted">Horários de Brasília.</p>'+[...data.matches].sort((a,b)=>(a.scheduled_at||'z').localeCompare(b.scheduled_at||'z')).map(m=>`<section class="card"><span class="badge">${esc(m.code)} · ${esc(m.phase)}</span><h3>${esc(nameOf(data.teams,m.team_a))} × ${esc(nameOf(data.teams,m.team_b))}</h3><p>${m.scheduled_at?esc(new Date(m.scheduled_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})):'Horário a definir'}</p><p class="muted">${esc(nameOf(data.categories,m.category_id))}</p></section>`).join('')+(data.matches.length?'':'<p>Nenhum confronto agendado.</p>');
 }
 function sheetsPage() {
   return '<h2>Súmulas disponíveis</h2><p class="notice">Consulta conectada. O formulário de envio e a aprovação ainda estão em desenvolvimento nesta área.</p>'+data.lineup_sheets.map(s=>`<section class="card"><h3>${esc(nameOf(data.teams,s.team_id))} · ${esc(data.matches.find(m=>m.id===s.match_id)?.code)}</h3><span class="badge">${esc({draft:'Rascunho',awaiting_captain:'Aguardando capitão',submitted:'Enviada',approved:'Aprovada'}[s.status])}</span>${s.slots.map((slot,i)=>`<p>${i+1}. ${slot.wo?'WO':(slot.players||[]).map(id=>esc(data.players.find(p=>p.id===id)?.display_name||'Jogador indisponível')).join(' / ')}</p>`).join('')}</section>`).join('')+(data.lineup_sheets.length?'':'<p>Nenhuma súmula disponível para seu acesso. Escalações adversárias só aparecem após a aprovação das duas equipes.</p>');
 }
 function adminPage() {
   if(!isAdmin())return '<p>Acesso restrito ao administrador.</p>';
   return '<h2>Cadastros do torneio</h2><p class="muted">Os cadastros são gravados no banco. O torneio permanece em preparação.</p><div class="grid">'+
     form('categories','Categoria',field('Nome da categoria','categoryName'))+
     form('teams','Equipe',select('Categoria','categoryId',data.categories)+field('Nome da equipe','teamName'))+
     form('players','Jogador',select('Equipe','teamId',data.teams)+field('Nome do jogador','playerName'))+
     form('courts','Quadra',field('Nome da quadra','courtName'))+
     form('announcements','Aviso',field('Título','title')+'<label for="f-body">Texto</label><textarea id="f-body" name="body" maxlength="4000" required rows="4"></textarea><p class="small muted">Salvo como rascunho, visível apenas ao administrador.</p>')+
     '</div><section class="card"><h3>Quadras cadastradas</h3><ul>'+data.courts.map(c=>`<li>${esc(c.name)}</li>`).join('')+'</ul></section>';
 }
 function render() {
   $('#tabs').hidden=!selected;$('#tabs [data-tab="admin"]').hidden=!isAdmin();if(tab==='admin'&&!isAdmin())tab='overview';
   document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false'));
   if(!selected) {$('#content').innerHTML='<section class="card"><h2>'+ (user?'Acesso aguardando configuração':'Torneio em preparação')+'</h2><p>'+(user?'Sua conta está autenticada, mas ainda não possui acesso a um torneio. O responsável precisa vincular seu usuário ao torneio e definir sua função.':'Ainda não há torneios publicados. A organização pode entrar para preparar os cadastros.')+'</p></section>';return;}
   $('#content').innerHTML=({overview,teams:teamsPage,schedule,sheets:sheetsPage,admin:adminPage}[tab])();
 }
 $('#loginType').onchange=()=>{const phone=$('#loginType').value==='phone';$('#identityLabel').textContent=phone?'Telefone com DDI (ex.: +5511999999999)':'E-mail';$('#identity').type=phone?'tel':'email';};
 $('#login').onsubmit=async e=>{
   e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;
   try {
     const f=new FormData(e.target),kind=f.get('kind');
     const credentials={password:f.get('password'),[kind]:kind==='phone'?ConnectCore.phone(f.get('identity')):String(f.get('identity')).trim()};
     const {error}=await db.auth.signInWithPassword(credentials);
     $('#password').value='';if(error)throw new Error('Não foi possível entrar. Verifique os dados e se a conta do aplicativo está ativa.');
     message('Acesso autenticado. Carregando suas permissões…');
   } catch(error) {message(errorMessage(error),true);} finally {$('#password').value='';button.disabled=false;}
 };
 $('#logout').onclick=async()=>{
   const {error}=await db.auth.signOut({scope:'local'});
   if(error){message('Não foi possível encerrar a sessão. Tente novamente.',true);return;}
   user=null;clearPrivate();renderSession();message('Você saiu.');await load();
 };
 $('#refresh').onclick=load;
 $('#tournament').onchange=async e=>{selected=e.target.value;data=empty();$('#content').replaceChildren();await load();};
 $('#tabs').onclick=e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;render();}};
 $('#content').onsubmit=async e=>{
   const kind=e.target.dataset.create;if(!kind)return;e.preventDefault();if(!isAdmin())return;
   const button=e.target.querySelector('button');button.disabled=true;const f=new FormData(e.target),tid=selected;let record;
   try {
     if(kind==='categories')record={tournament_id:tid,name:ConnectCore.name(f.get('categoryName'))};
     if(kind==='teams')record={tournament_id:tid,category_id:f.get('categoryId'),name:ConnectCore.name(f.get('teamName'))};
     if(kind==='players')record={team_id:f.get('teamId'),display_name:ConnectCore.name(f.get('playerName'))};
     if(kind==='courts')record={tournament_id:tid,name:ConnectCore.name(f.get('courtName'))};
     if(kind==='announcements') {const body=String(f.get('body')).trim();if(!body||body.length>4000)throw new Error('Informe um texto de até 4.000 caracteres.');record={tournament_id:tid,title:ConnectCore.name(f.get('title')),body,published:false};}
     if(!record)throw new Error('Cadastro não reconhecido.');
     await query(db.from(kind).insert(record).select('id').single());message('Cadastro salvo no banco.');await load();
   } catch(error){message(errorMessage(error),true);} finally {button.disabled=false;}
 };
 try {
   if(!window.supabase)throw new Error('Não foi possível carregar a conexão. Recarregue a página e verifique sua internet.');
   db=window.supabase.createClient('https://qarwdiwhyierlkprnbbn.supabase.co','sb_publishable_Pjdbd-Cvyu8P2rrGowC9uw_h9YHIRZZ',{auth:{storage:window.sessionStorage,storageKey:'torneio-colonia-auth',detectSessionInUrl:false}});
   db.auth.onAuthStateChange((event,session)=>{
     if(['INITIAL_SESSION','SIGNED_IN','SIGNED_OUT','USER_UPDATED'].includes(event)) {
       user=session?.user||null;clearPrivate();renderSession();setTimeout(load,0);
     }
   });
 } catch(error) {$('#connection').textContent='Conexão indisponível';message(errorMessage(error),true);$('#login button').disabled=true;$('#refresh').disabled=true;}
}
