import { BossGame, Event, Target } from './boss-game'

const WORLD_KEYS = ['state','room','spawned','defeated','spawnTimer','hp','health','phase','timer','stateDuration','elapsed','shots','hits','score','best','attack','weak','interrupts','stagger','required','impactDone','barrageReleased','finalUsed','feedback','feedbackTime','combo','comboTimer','maxCombo','kills','headshots','perfects','hitSerial','hitPoints','hitKind','generators','enemies','debris','lane','moves','plates','pylons','shielded','shields','saucers','saucerTimer','saucerNext','slips'] as const
const SHARED_EVENTS: Event[] = ['hurt','interrupt','bell','phase','win','charge','impact','kill','combo','lose','plate','pylon','shield','breach','saucer','drop','downed','beam']
const ALL_EVENTS: string[] = ['shot','hit','armor','reload','loaded','hurt','interrupt','bell','phase','win','charge','impact','crit','kill','combo','perfect','jam','lose','plate','pylon','shield','breach','saucer','drop','downed','beam']
type Packet = Record<string, any>
type Input = { held:boolean; target:Target; reload:number }
type Effect = { id:number; event:Event }
export type Lobby = { id:string; owner:string; name:string; seen:number }
const validTarget=(t:unknown):t is Target => t===null || (typeof t==='number'&&Number.isInteger(t)&&t>=0&&t<6) || (typeof t==='string'&&/^(left|right|head|body|core|enemy:[0-3]|skull:[0-3]|generator:[01]|plate:[0-2]|pylon:[01]|saucer:[01])$/.test(t))

/** Two-seat, host-authoritative party. Transport is injected for deterministic tests. */
export class CoopSession {
  role:'off'|'host'|'guest'='off'
  stage:'browsing'|'waiting'|'joining'|'countdown'|'playing'='browsing'
  session=''; peer=''; hostId=''; countdown=0; notice=''
  lobbies:Lobby[]=[]
  readonly partner=new BossGame()
  private now=0; private sent=0; private heard=0; private advertised=0
  private serial=0; private received=-1; private inputSeq=0; private lastInput=-1
  private reloadSeq=0; private lastReload=0; private remoteAt=-100
  private remote:Input={held:false,target:null,reload:0}
  private effects:Effect[]=[]; private effectId=0; private seenEffect=0
  private actor:'host'|'guest'='host'
  private started=false
  onStart:()=>void=()=>{}
  onDisconnect:(reason:string)=>void=()=>{}
  onLocalEffect:(event:Event)=>void=()=>{}
  constructor(readonly game:BossGame, private send:(packet:Packet)=>void, private identity:()=>{id:string;name:string}) {}
  install() {
    this.onLocalEffect=this.game.onEvent
    this.game.onEvent=event=>{
      if(this.role==='host') {
        const shared=SHARED_EVENTS.includes(event)
        if(this.actor==='host'||shared)this.onLocalEffect(event)
        if(this.actor==='guest'||shared)this.record(event)
      } else this.onLocalEffect(event)
    }
    this.partner.onEvent=event=>this.record(event)
  }
  private record(event:Event){this.effects.push({id:++this.effectId,event});if(this.effects.length>32)this.effects.shift()}
  private emit(type:string,extra:Packet={}){this.send({v:1,type,session:this.session,...extra})}
  host() {
    this.leave();const me=this.identity();if(!me.id){this.notice='Waiting for your Decentraland identity…';return}
    this.role='host';this.stage='waiting';this.hostId=me.id
    this.session=`${me.id}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2,8)}`
    this.heard=this.now;this.notice='Waiting for player 2';this.advertise()
  }
  join(lobby:Lobby) {
    this.leave();if(!this.identity().id){this.notice='Waiting for your Decentraland identity…';return}
    this.role='guest';this.stage='joining';this.session=lobby.id;this.hostId=lobby.owner
    this.heard=this.now;this.notice=`Joining ${lobby.name}…`;this.emit('join',{to:this.hostId})
  }
  leave() {
    if(this.role!=='off')this.emit('leave',{to:this.role==='host'?this.peer:this.hostId})
    this.role='off';this.stage='browsing';this.session='';this.peer='';this.hostId='';this.started=false
    this.serial=0;this.received=-1;this.inputSeq=0;this.lastInput=-1;this.reloadSeq=0;this.lastReload=0
    this.effects=[];this.effectId=0;this.seenEffect=0;this.remoteAt=-100;this.remote={held:false,target:null,reload:0}
    this.countdown=0;this.notice='';this.partner.stop()
  }
  private disconnected(reason:string){this.leave();this.notice=reason;this.game.stop();this.onDisconnect(reason)}
  private advertise(){this.emit('offer',{name:this.identity().name.slice(0,32)});this.advertised=this.now}
  requestReload(){if(this.role==='guest')this.reloadSeq++;else this.game.reload()}
  receive(p:Packet,sender:string) {
    if(!p||p.v!==1||typeof p.type!=='string'||sender==='self'||sender===this.identity().id)return
    if(p.type==='offer'&&typeof p.session==='string'&&p.session.length<180&&typeof p.name==='string') {
      const old=this.lobbies.find(l=>l.id===p.session)
      if(old)old.seen=this.now
      else if(this.lobbies.length<16)this.lobbies.push({id:p.session,owner:sender,name:p.name.slice(0,32),seen:this.now})
      return
    }
    if(!this.session||p.session!==this.session)return
    if(p.type==='join'&&this.role==='host'&&p.to===this.identity().id) {
      if(this.peer&&this.peer!==sender){this.emit('full',{to:sender});return}
      if(!this.peer&&this.stage==='waiting'){
        this.peer=sender;this.heard=this.now;this.stage='countdown';this.countdown=3
        this.notice='Player 2 connected';this.snapshot()
      }else if(this.peer===sender)this.snapshot()
      return
    }
    if(p.type==='full'&&this.role==='guest'&&sender===this.hostId&&p.to===this.identity().id){this.disconnected('That game is full. Choose another host.');return}
    if(p.type==='leave'&&((this.role==='host'&&sender===this.peer)||(this.role==='guest'&&sender===this.hostId))){this.disconnected('Your partner left. Choose a new game.');return}
    if(this.role==='host'&&sender===this.peer&&p.type==='input'&&Number.isSafeInteger(p.seq)&&p.seq>this.lastInput) {
      if(typeof p.held!=='boolean'||!validTarget(p.target)||!Number.isSafeInteger(p.reload)||p.reload<0)return
      this.lastInput=p.seq;this.heard=this.now;this.remoteAt=this.now
      this.remote={held:p.held,target:p.target,reload:p.reload}
      return
    }
    if(this.role!=='guest'||sender!==this.hostId||p.type!=='state'||p.to!==this.identity().id||!Number.isSafeInteger(p.seq)||p.seq<=this.received)return
    if(!['countdown','playing'].includes(p.stage)||!Number.isFinite(p.countdown)||!this.validWorld(p.world)||!p.weapon||!['ammo','reloadLeft','cooldown'].every(k=>Number.isFinite(p.weapon[k])))return
    this.received=p.seq;this.heard=this.now;this.stage=p.stage;this.countdown=p.countdown
    for(const key of WORLD_KEYS)(this.game as any)[key]=p.world[key]
    Object.assign(this.game,{ammo:p.weapon.ammo,reloadLeft:p.weapon.reloadLeft,cooldown:p.weapon.cooldown})
    if(this.stage==='playing'&&!this.started){this.started=true;this.onStart()}
    if(Array.isArray(p.effects))for(const e of p.effects.slice(-32)) {
      if(Number.isSafeInteger(e.id)&&e.id>this.seenEffect&&ALL_EVENTS.includes(e.event)){
        this.seenEffect=e.id;this.onLocalEffect(e.event)
      }
    }
  }
  private validWorld(w:Packet) {
    if(!w||!['idle','intro','wave','shield','travel','recover','windup','slam','exposed','barrage','beam','sweep','transition','final','dying','won','lost'].includes(w.state))return false
    if(![1,2,3].includes(w.room)||![1,2,3].includes(w.phase)||!['left','right'].includes(w.weak)||![-1,0,1].includes(w.lane))return false
    for(const k of WORLD_KEYS){
      const sample=this.game[k],v=w[k]
      if(typeof sample==='number'&&(!Number.isFinite(v)||Math.abs(v)>1e9))return false
      if(typeof sample==='boolean'&&typeof v!=='boolean')return false
      if(typeof sample==='string'&&(typeof v!=='string'||v.length>200))return false
    }
    for(const key of ['enemies','debris','generators','plates','pylons','saucers'] as const){
      if(!Array.isArray(w[key])||w[key].length!==this.game[key].length)return false
      for(let i=0;i<w[key].length;i++){
        const sample=this.game[key][i],v=w[key][i]
        if(typeof sample==='number'){if(!Number.isFinite(v))return false;continue}
        if(!v||typeof v!=='object')return false
        for(const field of Object.keys(sample)){
          const expected=(sample as any)[field],actual=v[field]
          if(typeof actual!==typeof expected||(typeof actual==='number'&&!Number.isFinite(actual)))return false
        }
      }
    }
    return true
  }
  private snapshot() {
    if(!this.peer)return
    const world:Packet={};for(const key of WORLD_KEYS)world[key]=this.game[key]
    this.emit('state',{to:this.peer,seq:++this.serial,stage:this.stage,countdown:this.countdown,world,
      weapon:{ammo:this.partner.ammo,reloadLeft:this.partner.reloadLeft,cooldown:this.partner.cooldown},effects:this.effects})
  }
  tick(dt:number,held:boolean,target:Target) {
    this.now+=dt;this.sent+=dt
    this.lobbies=this.lobbies.filter(l=>this.now-l.seen<4)
    if(this.role==='off')return
    if(this.role==='host'&&this.stage==='waiting'&&this.now-this.advertised>=1)this.advertise()
    if((this.role==='guest'||this.peer)&&this.now-this.heard>8){this.disconnected('Connection lost. Choose a new game.');return}
    if(this.role==='guest') {
      if(this.sent>=.1){this.sent=0;this.emit(this.stage==='joining'?'join':'input',this.stage==='joining'?{to:this.hostId}:{seq:++this.inputSeq,held,target,reload:this.reloadSeq})}
      return
    }
    if(this.stage==='countdown') {
      this.countdown=Math.max(0,this.countdown-dt)
      if(this.countdown===0){this.game.start();this.partner.start();this.stage='playing';this.started=true;this.onStart()}
    }
    if(this.stage==='playing') {
      this.partner.state=this.game.state;this.partner.room=this.game.room
      const remoteHeld=this.now-this.remoteAt<.35&&this.remote.held
      this.partner.tickWeapon(dt)
      if(this.remote.reload>this.lastReload){this.lastReload=this.remote.reload;this.partner.reload()}
      if(remoteHeld)this.shootPartner(this.remote.target)
    }
    if(this.peer&&this.sent>=.1){this.sent=0;this.snapshot()}
  }
  private shootPartner(target:Target) {
    const g=this.game,other=this.partner
    const saved={ammo:g.ammo,reloadLeft:g.reloadLeft,cooldown:g.cooldown}
    Object.assign(g,{ammo:other.ammo,reloadLeft:other.reloadLeft,cooldown:other.cooldown})
    this.actor='guest'
    try{g.shoot(target)}finally{
      other.ammo=g.ammo;other.reloadLeft=g.reloadLeft;other.cooldown=g.cooldown
      Object.assign(g,saved);this.actor='host'
    }
  }
}
