const assert=require('node:assert/strict')
const {load}=require('./helpers.cjs')
const animation=load('src/alien-animation.ts')
const boss=load('src/boss-game.ts',{'./alien-animation':animation})
const {CoopSession}=load('src/coop-session.ts',{'./boss-game':boss})
let queue=[],clock=0,maxBytes=0,drop=false
const clients=[]
function client(id){
 const game=new boss.BossGame(),effects=[];game.onEvent=e=>effects.push(e)
 const session=new CoopSession(game,p=>{const raw=JSON.stringify(p);maxBytes=Math.max(maxBytes,raw.length);if(!drop)queue.push({id,p:JSON.parse(raw)})},()=>({id,name:id.toUpperCase()}))
 session.install();let starts=0,disconnects=0
 session.onStart=()=>starts++;session.onDisconnect=()=>disconnects++
 const c={id,game,session,effects,starts:()=>starts,disconnects:()=>disconnects};clients.push(c);return c
}
function flush(){const pending=queue;queue=[];for(const {id,p} of pending)for(const c of clients)if(c.id!==id)c.session.receive(p,id)}
const a=client('host'),b=client('guest'),third=client('third')
function frame(heldA=false,heldB=false,target=null){
 clock+=.02
 for(const c of clients){
  const held=c===a?heldA:c===b?heldB:false
  if(c.session.role==='host'&&c.session.stage==='playing'){
   c.game.tick(.02)
  }
  c.session.tick(.02,held,target)
 }
 flush()
}
function run(seconds,heldA=false,heldB=false,target=null){for(let i=0;i<Math.ceil(seconds/.02);i++)frame(heldA,heldB,target)}
a.session.host();flush();assert.equal(b.session.lobbies.length,1)
b.session.join(b.session.lobbies[0]);flush();flush()
assert.equal(a.session.stage,'countdown');assert.equal(b.session.stage,'countdown')
assert.equal(a.game.state,'idle');assert.equal(b.game.state,'idle','No combat before ready countdown')
third.session.join(third.session.lobbies[0]);flush();flush();assert.equal(third.session.role,'off');assert.match(third.session.notice,/full/)
run(3.2);assert.equal(a.starts(),1);assert.equal(b.starts(),1)
assert.equal(a.game.state,'intro');assert.equal(b.game.state,'intro')
run(3);assert(a.game.active);assert.equal(a.game.room,b.game.room)
// Guest-only fire affects the same enemies without using host ammunition.
run(1,true,true,'enemy:0')
assert(a.game.shots>0);assert.equal(a.game.ammo,12);assert(a.session.partner.ammo<12)
assert.equal(b.game.ammo,a.session.partner.ammo)
assert(b.effects.includes('shot'));assert(!a.effects.includes('shot'),'Partner muzzle effects are not applied to the host gun')
b.session.requestReload();run(1.6);assert.equal(a.session.partner.ammo,12);assert.equal(b.game.ammo,12)
const health=a.game.health;a.game.hurt(12);assert.equal(a.game.health,health-12)
run(.2);assert.equal(b.game.health,a.game.health)
// Two clients see one counter and one boss phase transition.
a.game.room=3;a.game.change('windup',10);a.game.weak='left';a.game.stagger=0;a.game.required=4
run(1.4,false,true,'left');assert.equal(a.game.interrupts,1);run(.2)
assert.equal(b.game.interrupts,1);assert.equal(b.effects.filter(e=>e==='interrupt').length,1,'Repeated snapshots do not repeat effects')
a.game.plates=[0,0,0];a.game.hp=boss.MAX_HP*2/3+5;a.game.change('exposed',5)
run(.8,false,true,'head');assert.equal(a.game.phase,2);run(.2);assert.equal(b.game.phase,2);assert.deepEqual(Array.from(b.game.plates),[0,0,0])
// Both see the shield go up, and the guest's fire brings a pylon down for both.
run(2.6);assert.equal(a.game.shielded,true);run(.2);assert.equal(b.game.shielded,true);assert.deepEqual(Array.from(b.game.pylons),[boss.PYLON_HP,boss.PYLON_HP])
assert(b.effects.includes('shield'));const shieldedHp=a.game.hp
run(1.6,false,true,'pylon:0');assert.equal(a.game.pylons[0],0);assert.equal(a.game.shielded,true);run(.2);assert.equal(b.game.pylons[0],0)
assert.equal(b.effects.filter(e=>e==='pylon').length,1);assert.equal(a.game.hp,shieldedHp)
// A saucer's visit and where he stands are shared too.
a.game.saucerTimer=0;a.game.lane=1;run(.3);assert(a.game.saucers[0].active);assert(b.game.saucers[0].active);assert.equal(b.game.lane,1);assert(b.effects.includes('saucer'))
run(1,false,true,'saucer:0');run(1.2,false,true,'saucer:0');assert.equal(a.game.saucers[0].active,false);run(.2);assert.equal(b.game.saucers[0].active,false);assert(b.effects.includes('downed'))
// Forged, duplicate and old-session commands cannot alter the party.
const shots=a.game.shots
a.session.receive({v:1,type:'input',session:a.session.session,seq:999,held:true,target:'head',reload:0},'intruder')
assert.equal(a.game.shots,shots)
a.session.receive({v:1,type:'input',session:a.session.session,seq:999,held:true,target:'enemy:999',reload:0},'guest')
assert.equal(a.game.shots,shots)
const oldPacket={v:1,type:'state',session:a.session.session,to:'guest',seq:-1,stage:'playing',countdown:0}
b.session.receive(oldPacket,'host');assert.equal(b.game.phase,2)
// Input timeout stops remote firing, then session timeout returns both to selection.
drop=true;const priorShots=a.game.shots;run(1,false,true,'head');assert(a.game.shots-priorShots<=2)
run(8);assert.equal(a.session.role,'off');assert.equal(b.session.role,'off');assert.equal(a.game.state,'idle');assert.equal(b.game.state,'idle')
assert.equal(a.disconnects(),1);assert.equal(b.disconnects(),1)
drop=false;queue=[]
a.session.host();flush();b.session.join(b.session.lobbies.find(l=>l.id===a.session.session));flush();flush();run(3.2)
assert.equal(a.starts(),2);assert.equal(b.starts(),2,'New session does not inherit stale packet counters')
b.session.leave();flush();assert.equal(a.session.role,'off');assert.equal(a.game.state,'idle')
assert(maxBytes<10000,'Snapshot payload budget')
console.log(`PASS: two-client discovery, join/countdown, full lobby, shared battle, separate ammo, reload, counters/phases, shield, pylons and saucers, effect deduplication, sender checks, stale input, timeout, leave/rejoin. Largest packet: ${maxBytes} bytes.`)
