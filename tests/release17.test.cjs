const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parse}=require('node-html-parser');
const T=require('../app/tournament.js'),C=require('../app/core.js'),D=require('../app/storage.js');
const {boot}=require('./ui-harness.cjs');
function event(n,scheme='swiss'){
 const s=T.newDay();
 Object.assign(s.categories[0],{planned:n,scheme,scoreFormat:'classic',circles:1});
 for(let i=0;i<n;i++)s.entries.push({id:'p'+i,category:'xd',players:[{name:'Иван Иванов'+i},{name:'Анна Антонова'+i}]});
 T.prepareDraw(s,'xd');return s;
}
test('new XD and subsequent categories have two mandatory blank choices and 2 minutes rest',()=>{
 const ui=boot({hash:'#tournament'}),read=()=>D.decode(ui.storage.get(D.key));
 const day=read();
 assert.equal(day.settings.restMinutes,2);assert.equal(day.categories.length,1);
 assert.equal(day.categories[0].code,'XD');assert.throws(()=>T.start(day),/выберите/);
 assert.equal(parse(ui.html()).querySelectorAll('select[required] option[value=""][selected]').length,2);
 ui.change({plan:'division',index:'0'},'md');assert.equal(read().categories[0].name,'MD');
 ui.change({plan:'name',index:'0'},'Микс');ui.change({plan:'division',index:'0'},'xd');
 assert.equal(read().categories[0].name,'Микс');
 ui.change({plan:'scoreFormat',index:'0'},'two15');assert.equal(read().categories[0].scheme,'');
 ui.change({plan:'scheme',index:'0'},'swiss');assert.equal(read().categories[0].scoreFormat,'two15');
 ui.click({action:'add-plan-category'});
 const added=read().categories[1];assert.equal(added.code,'MS');assert.equal(added.scheme,'');assert.equal(added.scoreFormat,'');
});
test('a manually selected Swiss bye and first pairings survive cancellation; running courts accept 2x15',()=>{
 const s=event(9),order=T.preparedOrder(s,'xd'),bye=order[1];
 T.swapDraw(s,'xd',bye,order.at(-1));T.start(s,100);
 const pairs=s.matches.map(m=>[m.a,m.b]);
 assert.equal(s.byes[0].entryId,bye);C.assign(s,s.matches[0].id,1,200);
 T.cancelStart(s);assert.equal(s.startedAt,undefined);assert.equal(s.matches.length,0);
 T.start(s,300);assert.deepEqual(s.matches.map(m=>[m.a,m.b]),pairs);assert.equal(s.byes[0].entryId,bye);
 C.assign(s,s.matches[0].id,1,400);
 T.updateLiveCategory(s,'xd','scoreFormat','two15');
 T.finish(s,s.matches[0].id,[[15,9],[15,11]],500);T.validate(s);
 assert.throws(()=>T.cancelStart(s),/первого результата/);
});
test('blocked queued game can be scored without affecting a live court or inventing a call',()=>{
 const s=event(6,'circle');T.start(s);C.assign(s,s.matches[0].id,1);
 const later=s.matches.find(m=>m.status==='queued'&&!C.matchAvailability(s,m).available);
 const ui=boot({realState:s,hash:'#dashboard'});
 const page=parse(ui.html()),row=page.querySelector('[data-match="'+later.id+'"]');
 assert.equal(row.querySelector('.block-reasons'),null);
 assert.match(row.getAttribute('title'),/играет на корте 1/);
 assert.ok(row.querySelector('.activity-busy'));
 assert.equal(page.querySelectorAll('.topbar .menu-trigger').length,2);
 assert.ok(page.querySelector('.topbar .btn.dark[data-action="board"]'));
 ui.click({action:'score',id:later.id});
 assert.doesNotMatch(ui.node('#dialog').innerHTML,/undefined|return-queue/);
 for(const i of [0,1]){ui.input('#score-'+i+'-0','21');ui.input('#score-'+i+'-1','13');}
 ui.click({action:'save-score'});
 const saved=D.decode(ui.storage.get(D.key)),result=saved.matches.find(m=>m.id===later.id);
 assert.equal(result.status,'done');assert.equal(result.startedAt,undefined);assert.equal(result.playedCourt,undefined);
 assert.equal(saved.matches[0].court,1);
});
test('circle queue prioritizes rounds and auto call skips unavailable matches',()=>{
 const s=event(6,'circle');T.start(s);
 const first=s.matches[0];T.finish(s,first.id,[[21,14],[21,12]]);
 assert.deepEqual(C.queue(s).map(m=>m.round),C.queue(s).map(m=>m.round).sort((a,b)=>a-b));
 C.assign(s,s.matches[1].id,1);
 const rounds=C.queueItems(s).map(m=>m.round);
 assert.deepEqual(rounds,rounds.slice().sort((a,b)=>a-b));
 const ui=boot({realState:s,hash:'#dashboard'});ui.click({action:'auto-call'});
 assert.ok(ui.run('state.matches.filter(m=>m.status==="playing").length')>=2);
});
test('board hides preparation until pinned, shows opponent numbers, centred two-game scores and court labels',()=>{
 const s=event(8);T.start(s);
 T.finish(s,s.matches[0].id,[[21,14],[21,12]]);C.assign(s,s.matches[1].id,1);
 const board=()=>parse(boot({realState:s,hash:'#board'}).html());
 const view=board();assert.equal(view.querySelector('.board-next'),null);
 assert.equal(view.querySelectorAll('.games-2').length,2);assert.equal(view.querySelectorAll('.opponent-number').length,2);
 assert.equal(view.querySelector('.game-result.playing small').text,'КОРТ');
 s.matches[2].pinned=true;assert.equal(board().querySelectorAll('.board-next-match').length,1);
});
test('local connection failure offers retry without changing the saved tournament',async()=>{
 const ui=boot({fetcher:async()=>{throw new TypeError('Failed to fetch')}});
 const raw=ui.storage.get(D.key);await ui.run("location.hostname='127.0.0.1';leagueImportDialog()");
 assert.match(ui.node('#dialog').innerHTML,/START-WINDOWS.cmd/);assert.match(ui.node('#dialog').innerHTML,/retry-network/);
 assert.equal(ui.storage.get(D.key),raw);
});

test('restoration compares days, backs up current results and reopens a closed event',async()=>{
 const active=event(6,'circle'),closed=event(2,'circle');
 T.start(active);T.start(closed);
 T.finish(closed,closed.matches[0].id,[[21,14],[21,12]]);
 closed.closed=true;closed.closedAt=Date.now();closed.sentAt=Date.now();
 const ui=boot({realState:active});await ui.restore(closed);
 assert.match(ui.node('#dialog').innerHTML,/Сейчас на устройстве/);
 assert.equal(ui.downloads.length,0);ui.click({action:'restore-backup'});
 assert.equal(D.decode(await ui.downloads[0].text()).id,active.id);
 assert.equal(ui.run('state.id'),closed.id);assert.match(ui.node('#dialog').innerHTML,/Открыть для исправления/);
 ui.click({action:'reopen-day'});assert.equal(ui.run('state.closed'),false);assert.equal(ui.run('state.sentAt'),undefined);
});
test('organizer retains a chess table for each group after the group stage',()=>{
 const s=event(6,'circle');
 Object.assign(s.categories[0],{scheme:'groups',groupCount:2,routes:[1,0,0],playoffs:[{mode:'single'}]});
 T.start(s);
 const tables=()=>parse(boot({realState:s,hash:'#standings'}).html()).querySelectorAll('table.chess-table');
 assert.equal(tables().length,2);
 while(s.matches.some(m=>m.status==='queued'))T.finish(s,s.matches.find(m=>m.status==='queued').id,[[21,15],[21,14]]);
 s.closed=true;T.validate(s);assert.equal(tables().length,2);
});
