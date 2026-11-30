import { ALIEN_CLIP_SECONDS, ATTACK_CONTACT, NOVA_RELEASE } from './alien-animation'
export type Vec = { x: number; y: number; z: number }
export type State = 'idle' | 'intro' | 'wave' | 'shield' | 'travel' | 'recover' | 'windup' | 'slam' | 'exposed' | 'barrage' | 'transition' | 'final' | 'dying' | 'won' | 'lost'
export type Target = 'left' | 'right' | 'head' | 'body' | `enemy:${number}` | `skull:${number}` | `generator:${number}` | number | null
export type Event = 'shot' | 'hit' | 'armor' | 'reload' | 'loaded' | 'hurt' | 'interrupt' | 'bell' | 'phase' | 'win' | 'charge' | 'impact' | 'crit' | 'kill' | 'combo' | 'perfect' | 'jam' | 'lose'
export type HitKind = 'hit' | 'crit' | 'kill' | 'weak' | 'punish'
export type Debris = { active: boolean; x: number; y: number; z: number; age: number; duration: number; hp: number; lane: number; startX:number }
export const MAX_HP = 1800, MAGAZINE = 12, RELOAD_TIME = 1.15
/** Seconds a streak survives without a hit, and the hits needed for each half-step of multiplier. */
export const COMBO_WINDOW = 3.2, COMBO_STEP = 6, COMBO_MAX = 4
/** Active reload: a second press inside this share of the reload finishes it instantly. */
export const PERFECT_START = .42, PERFECT_END = .6
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
export function raySphere(o: Vec, d: Vec, c: Vec, radius: number) {
  const x=c.x-o.x, y=c.y-o.y, z=c.z-o.z, t=x*d.x+y*d.y+z*d.z
  const q=x*x+y*y+z*z-t*t
  if(q>radius*radius) return Infinity
  const h=Math.sqrt(radius*radius-q)
  return t-h>0?t-h:t+h>0?t+h:Infinity
}
export class BossGame {
  get combat() { return this.active && !['intro','travel','transition'].includes(this.state) }
  generators=[4,4]
  room=1; spawned=0; defeated=0; spawnTimer=0
  enemies=Array.from({length:4},()=>({active:false,x:8,y:1.2,z:7,hp:2,progress:0,lane:0,fast:false,respawn:0,hitPause:0,age:0,yaw:180,mode:'enter',attackDone:false}))
  get waveTotal() {return this.room===1?6:8}
  state: State = 'idle'
  hp=MAX_HP; health=100; phase=1; ammo=MAGAZINE; reloadLeft=0; cooldown=0
  timer=0; stateDuration=0; elapsed=0; shots=0; hits=0; score=0; best=0
  attack=0; weak: 'left'|'right'='left'; interrupts=0; stagger=0; required=4
  impactDone=false; barrageReleased=false
  get attackClip(): 'Heavy' | 'Leap' {return this.phase>=2&&this.attack%3===0?'Leap':'Heavy'}
  finalUsed=false; feedback=''; feedbackTime=0
  combo=0; comboTimer=0; maxCombo=0; kills=0; headshots=0; perfects=0; reloadTried=false
  // The newest landed shot, read by the presentation layer for hit markers and floating numbers.
  hitSerial=0; hitPoints=0; hitKind: HitKind='hit'
  get multiplier() { return Math.min(COMBO_MAX,1+Math.floor(this.combo/COMBO_STEP)*.5) }
  get reloadProgress() { return this.reloadLeft>0?1-this.reloadLeft/RELOAD_TIME:0 }
  private land(points:number,kind:HitKind) {
    const before=this.multiplier
    this.hits++;this.combo++;this.comboTimer=COMBO_WINDOW;this.maxCombo=Math.max(this.maxCombo,this.combo)
    const gained=Math.round(points*before);this.score+=gained
    this.hitSerial++;this.hitPoints=gained;this.hitKind=kind
    if(this.multiplier>before)this.onEvent('combo')
  }
  private breakCombo() { this.combo=0;this.comboTimer=0 }
  debris: Debris[]=Array.from({length:6},()=>({active:false,x:8,y:3,z:11,age:0,duration:3,hp:2,lane:0,startX:8}))
  onEvent: (event:Event)=>void=()=>{}
  get active() { return !['idle','won','lost','dying'].includes(this.state) }
  get vulnerable() { return this.state==='exposed' }
  get accuracy() { return this.shots?Math.round(this.hits/this.shots*100):0 }
  get objectiveProgress() {
    if(this.room===3)return this.hp/MAX_HP
    if(this.room===2&&(this.state==='shield'||this.state==='travel'))return (8-this.generators.reduce((a,b)=>a+b,0))/8
    return this.defeated/this.waveTotal
  }
  get objectiveLabel() {
    if(this.room===3)return `BOSS ACT ${this.phase} / 3   •   ${['','SECURITY PROTOCOL','PLASMA BARRAGE','OVERDRIVE'][this.phase]}`
    if(this.room===2&&(this.state==='shield'||this.state==='travel'))return `CONTROL ROOM   •   GENERATORS OFFLINE  ${this.generators.filter(h=>h===0).length} / 2`
    return `APPROACH ${this.room} / 2   •   ${this.room===1?'CAPTURE BAY':'CONTROL ROOM'}   •   ${this.defeated}/${this.waveTotal}`
  }
  get runTime() {const seconds=Math.floor(this.elapsed);return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`}
  get rank() {return this.health>=75&&this.accuracy>=80?'S':this.health>=50&&this.accuracy>=65?'A':this.accuracy>=45?'B':'C'}
  get prompt() {
    if(this.state==='shield')return `DESTROY THE SHIELD GENERATORS — ${this.generators.filter(h=>h===0).length}/2`
    if(this.state==='wave')return `CLEAR THE ${this.room===1?'CAPTURE BAY':'CONTROL ROOM'} — ${this.defeated}/${this.waveTotal}`
    if(this.state==='travel')return this.room===1?'BULKHEAD OPEN — CONTROL ROOM AHEAD':'COMMAND DECK — THE OVERSEER'
    if(this.state==='windup') return `BREAK THE ${this.weak.toUpperCase()} HAND — ${this.required-this.stagger} HITS TO INTERRUPT`
    if(this.state==='slam') return this.attackClip==='Leap'?'LEAP ATTACK — BRACE FOR IMPACT!':'HEAVY STRIKE — BRACE FOR IMPACT!'
    if(this.state==='barrage') return 'SHOOT THE INCOMING DEBRIS'
    if(this.state==='exposed') return 'STAGGERED — UNLOAD ON HIM!'
    if(this.state==='final') return 'FINAL ATTACK — FINISH HIM!'
    if(this.state==='transition') return this.phase===2?'PLASMA BARRAGE':'OVERDRIVE ENGAGED'
    if(this.state==='intro') return this.room===3?'THE OVERSEER HAS FOUND YOU':this.room===1?'CAPTURE BAY — SECURITY INBOUND':'INTRUDER DETECTED — SECURITY LOCKDOWN'
    if(this.state==='dying'||this.state==='won') return 'CONTAINMENT BROKEN'
    if(this.state==='lost') return 'SPECIMEN RECAPTURED'
    return this.phase===3?'KEEP FIRING — HEADSHOTS HIT HARDER':'SHOOT THE OVERSEER. BREAK HIS ATTACKS.'
  }
  change(state: State, seconds: number) { this.state=state; this.timer=seconds; this.stateDuration=seconds }
  clearDebris() { this.debris.forEach(d=>d.active=false) }
  start(bossOnly=false) {
    this.generators=[4,4];this.room=bossOnly?3:1;this.spawned=0;this.defeated=0;this.spawnTimer=.3;this.enemies.forEach(e=>{e.active=false;e.respawn=0;e.hitPause=0})
    this.hp=MAX_HP;this.health=100;this.phase=1;this.ammo=MAGAZINE;this.reloadLeft=0;this.cooldown=0
    this.elapsed=0;this.shots=0;this.hits=0;this.score=0;this.attack=0;this.interrupts=0;this.stagger=0;this.finalUsed=false;this.impactDone=false;this.barrageReleased=false
    this.feedback='';this.feedbackTime=0;this.combo=0;this.comboTimer=0;this.maxCombo=0;this.kills=0;this.headshots=0;this.perfects=0;this.reloadTried=false
    this.clearDebris();this.change('intro',2.8);this.onEvent('bell')
  }
  stop() { this.change('idle',0);this.clearDebris();this.enemies.forEach(e=>{e.active=false;e.respawn=0;e.hitPause=0});this.reloadLeft=0;this.room=1;this.breakCombo() }
  message(value:string) { this.feedback=value;this.feedbackTime=.7 }
  reload() {
    if(!this.active) return
    if(this.reloadLeft>0) {
      // One timing attempt per reload: inside the window the magazine is ready at once.
      if(this.reloadTried) return
      this.reloadTried=true
      const progress=this.reloadProgress
      if(progress>=PERFECT_START&&progress<=PERFECT_END) {
        this.reloadLeft=0;this.ammo=MAGAZINE;this.perfects++;this.score+=Math.round(50*this.multiplier)
        this.message('PERFECT RELOAD');this.onEvent('perfect')
      } else this.onEvent('jam')
      return
    }
    if(this.ammo===MAGAZINE) return
    this.reloadLeft=RELOAD_TIME;this.reloadTried=false;this.onEvent('reload')
  }
  hurt(amount:number) {
    if(!this.active) return
    this.health=Math.max(0,this.health-amount);this.breakCombo();this.onEvent('hurt')
    if(this.health===0) { this.onEvent('lose');this.change('lost',0);this.clearDebris();this.enemies.forEach(e=>{e.active=false;e.respawn=0;e.hitPause=0});this.reloadLeft=0 }
  }
  damage(amount:number) {
    this.hp=Math.max(0,this.hp-amount)
    if(this.hp===0) { this.clearDebris();this.reloadLeft=0;this.change('dying',2.5);this.onEvent('bell');return }
    const next=this.hp<=MAX_HP/3?3:this.hp<=MAX_HP*2/3?2:1
    if(next>this.phase) {
      this.phase=next;this.clearDebris();this.stagger=0;this.change('transition',2.4);this.onEvent('phase')
    } else if(this.phase===3&&this.hp<=140&&!this.finalUsed) {
      this.finalUsed=true;this.clearDebris();this.change('final',6.5);this.onEvent('bell')
    }
  }
  shoot(target:Target) {
    if(!this.active||this.state==='intro'||this.state==='travel'||this.state==='transition'||this.reloadLeft>0||this.cooldown>0) return false
    if(this.ammo<=0) { this.reload();return false }
    this.ammo--;this.shots++;this.cooldown=.18;this.onEvent('shot')
    if(typeof target==='string'&&(target.startsWith('enemy:')||target.startsWith('skull:'))) {
      const head=target.startsWith('skull:'),e=this.enemies[Number(target.slice(6))]
      if(e?.active&&this.state==='wave'){
        e.hp-=head?2:1;e.hitPause=.42;if(e.mode==='attack'&&!e.attackDone)e.age=1.65+(e.fast?2.4:3.8)
        if(e.hp<=0){
          e.active=false;e.respawn=1.65;this.defeated++;this.kills++;if(head)this.headshots++
          this.land(head?150:100,'kill');this.message(head?'HEADSHOT':'SECURITY DOWN');this.onEvent('kill')
        } else {this.land(head?30:10,head?'crit':'hit');this.onEvent(head?'crit':'hit')}
      } else this.breakCombo()
    } else if(typeof target==='string'&&target.startsWith('generator:')) {
      const i=Number(target.slice(10));
      if(this.room===2&&this.state==='shield'&&this.generators[i]>0){this.generators[i]--;this.land(25,this.generators[i]===0?'kill':'hit');this.onEvent('hit');if(this.generators[i]===0){this.onEvent('interrupt');this.message('GENERATOR DISABLED')}if(this.generators.every(h=>h===0)){this.change('travel',4.8);this.onEvent('phase')}}
      else {this.onEvent('armor');this.message('CLEAR SECURITY TO EXPOSE THE CORES')}
    } else if(typeof target==='number') {
      const d=this.debris[target]
      if(d?.active) { d.hp--;if(d.hp<=0) {d.active=false;this.land(75,'kill');this.message('DEBRIS DESTROYED');this.onEvent('kill')} else {this.land(10,'hit');this.onEvent('hit')} }
      else this.breakCombo()
    } else if(target===this.weak&&this.state==='windup') {
      this.stagger++;this.land(20,'weak');this.onEvent('hit');this.damage(10)
      if(this.state==='windup'&&this.stagger>=this.required) {
        this.interrupts++;this.score+=Math.round(150*this.multiplier);this.ammo=MAGAZINE;this.reloadLeft=0;this.message('COUNTER • MAGAZINE RESTORED');this.change('exposed',this.phase===1?3.4:2.8);this.onEvent('interrupt')
      }
    } else if(this.room===3&&(target==='head'||target==='body'||target==='left'||target==='right')) {
      const headshot=target==='head',damage=this.vulnerable?(headshot?18:11):(headshot?9:4)
      if(headshot)this.headshots++
      this.land(headshot?35:10,headshot?'crit':this.vulnerable?'punish':'hit');this.message(headshot?'HEADSHOT':this.vulnerable?'PUNISH!':'HIT');this.onEvent(headshot?'crit':'hit');this.damage(damage)
    } else if(target!==null) { this.onEvent('armor') }
    else this.breakCombo()
    if(this.ammo===0&&this.active) this.reload()
    return true
  }
  nextAttack() {
    this.attack++;this.stagger=0;this.required=this.phase===3?5:4
    if(this.phase>=2&&this.attack%2===0) {
      this.change('barrage',6.2);this.barrageReleased=false
      this.onEvent('bell')
    } else { this.weak=this.attack%2?'left':'right';this.change('windup',this.phase===1?3.2:this.phase===2?2.8:2.4);this.onEvent('charge') }
  }
  tickWeapon(dt:number) {
    this.cooldown=Math.max(0,this.cooldown-dt)
    if(this.reloadLeft>0) { this.reloadLeft=Math.max(0,this.reloadLeft-dt);if(this.reloadLeft===0) {this.ammo=MAGAZINE;this.onEvent('loaded')} }
  }
  tick(dt:number) {
    this.enemies.forEach(e=>{e.respawn=Math.max(0,e.respawn-dt);e.hitPause=Math.max(0,e.hitPause-dt)})
    this.feedbackTime=Math.max(0,this.feedbackTime-dt);this.tickWeapon(dt)
    if(this.comboTimer>0){this.comboTimer=Math.max(0,this.comboTimer-dt);if(this.comboTimer===0)this.combo=0}

    if(this.state==='dying') {
      this.timer-=dt
      if(this.timer<=0) {this.change('won',0);this.score+=Math.max(0,Math.round(240-this.elapsed))*10+this.health*20;this.best=Math.max(this.best,this.score);this.onEvent('win')}
      return
    }
    if(!this.active) return
    this.elapsed+=dt;this.timer-=dt
    if(this.state==='travel') {
      if(this.timer<=0){this.room++;this.spawned=0;this.defeated=0;this.spawnTimer=.3;this.ammo=MAGAZINE;this.reloadLeft=0;this.change('intro',this.room===3?3.2:2.2);this.onEvent('bell')}
      return
    }
    if(this.state==='wave') {
      this.spawnTimer-=dt
      if(this.spawned<this.waveTotal&&this.spawnTimer<=0){const e=this.enemies.find(e=>!e.active&&e.respawn===0);if(e){e.active=true;e.lane=this.spawned%4;e.fast=this.room===2&&this.spawned%3===2;e.hp=e.fast?3:2;e.progress=0;e.age=0;e.mode='enter';e.attackDone=false;this.spawned++;this.spawnTimer=this.room===1?1.35:2.7}}
      for(const e of this.enemies){if(!e.active||e.hitPause>0)continue;e.age+=dt;e.y=1.15
        const side=e.lane%2===0?-1:1,depth=7.2+Math.floor(e.lane/2)*.7
        const rush=e.fast?2.4:3.8,attackStart=1.65+rush
        const lateral=side*(3.8-1.2*clamp(e.age,0,1))
        const t=clamp((e.age-1.65)/rush,0,1)
        const across=e.age<1?lateral:side*2.6*(1-t)
        const forward=depth+(3-depth)*t
        e.x=this.room===1?8+across:forward+ .5;e.z=this.room===1?forward:7-across
        const facing=Math.atan2((this.room===1?8:2)-e.x,(this.room===1?1.5:7)-e.z)*180/Math.PI
        const entryYaw=this.room===1?-side*90:side<0?180:0
        const turn=clamp((e.age-1)/.65,0,1),delta=((facing-entryYaw+540)%360)-180
        e.yaw=e.age<1?entryYaw:e.age<1.65?entryYaw+delta*turn:facing
        e.mode=e.age<1?'enter':e.age<1.65?'spot':e.age<attackStart?'rush':'attack';e.progress=t
        if(e.mode==='attack'&&!e.attackDone&&e.age-attackStart>=ATTACK_CONTACT.Heavy){e.attackDone=true;this.hurt(15);if(!this.active)return}
        if(e.age>=attackStart+ALIEN_CLIP_SECONDS.Heavy){e.active=false;e.respawn=.5;this.defeated++}
      }
      if(this.spawned===this.waveTotal&&!this.enemies.some(e=>e.active)){this.change(this.room===2?'shield':'travel',this.room===2?0:4.8);if(this.room===2){this.ammo=MAGAZINE;this.reloadLeft=0}this.onEvent('interrupt')}
      return
    }
    if(this.state==='barrage'&&!this.barrageReleased&&this.stateDuration-this.timer>=NOVA_RELEASE){
      this.barrageReleased=true
      const count=this.phase===3?5:3
      for(let i=0;i<count;i++) Object.assign(this.debris[i],{active:true,x:4+i*(8/(count-1)),startX:4+i*(8/(count-1)),y:4.4+(i%2)*.7,z:11,age:0,duration:3.1+i*.25,hp:2,lane:i})
    }
    if(this.state==='slam'&&!this.impactDone&&this.stateDuration-this.timer>=ATTACK_CONTACT[this.attackClip]){
      this.impactDone=true;this.onEvent('impact');this.hurt(25);if(!this.active)return
    }
    for(const d of this.debris) {
      if(!d.active) continue
      d.age+=dt;const t=clamp(d.age/d.duration,0,1)
      d.x=8+(d.startX-8)*(1-t);d.z=11-8.6*t;d.y=4.4+(d.lane%2)*.7-2.2*t
      if(t>=1) {d.active=false;this.hurt(12);if(!this.active)return}
    }
    if(this.timer>0) return
    switch(this.state) {
      case 'intro':if(this.room<3)this.change('wave',0);else this.change('recover',1.2);break
      case 'transition':this.change('recover',1.2);break
      case 'recover':this.nextAttack();break
      case 'windup':this.impactDone=false;this.change('slam',ALIEN_CLIP_SECONDS[this.attackClip]);break
      case 'slam':this.change('exposed',2);break
      case 'barrage':this.change('exposed',3);break
      case 'exposed':this.change('recover',1.1);break
      case 'final':this.onEvent('impact');this.hurt(100);break
    }
  }
}
