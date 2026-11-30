import { ALIEN_CLIP_SECONDS, ATTACK_CONTACT, NOVA_RELEASE } from './alien-animation'
export type Vec = { x: number; y: number; z: number }
export type State = 'idle' | 'intro' | 'wave' | 'shield' | 'travel' | 'recover' | 'windup' | 'slam' | 'exposed' | 'barrage' | 'beam' | 'sweep' | 'transition' | 'final' | 'dying' | 'won' | 'lost'
export type Target = 'left' | 'right' | 'head' | 'body' | 'core' | `enemy:${number}` | `skull:${number}` | `generator:${number}` | `plate:${number}` | `pylon:${number}` | `saucer:${number}` | number | null
export type Event = 'shot' | 'hit' | 'armor' | 'reload' | 'loaded' | 'hurt' | 'interrupt' | 'bell' | 'phase' | 'win' | 'charge' | 'impact' | 'crit' | 'kill' | 'combo' | 'perfect' | 'jam' | 'lose'
  | 'plate' | 'pylon' | 'shield' | 'breach' | 'saucer' | 'drop' | 'downed' | 'beam'
export type HitKind = 'hit' | 'crit' | 'kill' | 'weak' | 'punish'
export type Debris = { active: boolean; x: number; y: number; z: number; age: number; duration: number; hp: number; lane: number; startX:number; startY:number; startZ:number }
export const MAX_HP = 4200, MAGAZINE = 12, RELOAD_TIME = 1.15
/** Seconds a streak survives without a hit, and the hits needed for each half-step of multiplier. */
export const COMBO_WINDOW = 3.2, COMBO_STEP = 6, COMBO_MAX = 4
/** Active reload: a second press inside this share of the reload finishes it instantly. */
export const PERFECT_START = .42, PERFECT_END = .6
/**
 * The Overseer fight is three acts, a third of his health each. Every act keeps what came before and
 * adds a layer of its own:
 *
 *  1. Security Protocol. He wears three armour plates. They crack only while he is staggered, and the
 *     act cannot end while one of them stands.
 *  2. Plasma Barrage. He opens behind a shield fed by two pylons, and raises it once more half way
 *     through. Saucers come to the window and beam guards in. Between shields he strikes, throws
 *     plasma and charges a beam from his eyes.
 *  3. Overdrive. No shield and an open core, but his strikes run straight into each other, and the
 *     saucers fire on the player as well.
 *
 * Every attack is answered by shooting something: the glowing hand, his eyes, the plasma, the pylons,
 * the saucer, the guards.
 */
/** He fights from three spots across the platform, this far apart, and visits them in this order. */
export const LANE_WIDTH = 2.4, ROUTE = [1, -1, 0, -1, 1, 0]
export const PLATE_BREAK = 150, PLATE_HP = 8, PYLON_HP = 5, SAUCER_HP = 5, BEAM_HITS = 5
/** The shield pylons, on the consoles either side of the reactor ring. */
export const PYLONS: Vec[] = [{ x: 4, y: 2.9, z: 12.5 }, { x: 12, y: 2.9, z: 12.5 }]
/** Where each saucer stops in the window to send its guards in: out to the sides and above his head, so he never stands in front of one. */
export const SAUCER_HOVER: Vec[] = [{ x: 3.4, y: 6.45, z: 14.12 }, { x: 12.6, y: 6.6, z: 14.6 }]
/** A saucer's visit, in seconds from its arrival: when it can first be hit, when it acts, when it has gone. */
export const SAUCER_OPEN = .8, SAUCER_ACT = 4.2, SAUCER_GONE = 5.2
/** The beam: how long the sweep lasts, and when in it the beam crosses the player. */
export const BEAM_SECONDS = 1.3, BEAM_CONTACT = .55
/** What each thing costs the player in vitals. His blows are lighter in the first act, while the player is still learning to break them. */
export const HURT = { strike: [0, 12, 16, 16], beam: 20, plasma: 8, guard: 12 }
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
  // Blows that have landed since the player last broke one. Each makes the next attack a hit easier to break.
  slips=0
  // Where he stands (-1, 0 or 1), and how many times he has moved.
  lane=0; moves=0
  plates=[PLATE_HP,PLATE_HP,PLATE_HP]
  // The shield is up while `shielded`; `shields` counts how many times he has raised it.
  pylons=[0,0]; shielded=false; shields=0
  saucers=Array.from({length:2},()=>({active:false,hp:0,age:0,acted:false})); saucerTimer=0; saucerNext=0
  /** What he does next. Act 1 only strikes; act 2 adds plasma and the beam; act 3 strikes twice running. */
  get attackKind(): 'strike'|'barrage'|'beam' {
    if(this.shielded)return 'barrage'
    if(this.phase===1)return 'strike'
    if(this.phase===2)return (['beam','strike','barrage'] as const)[this.attack%3]
    return (['beam','strike','strike','barrage'] as const)[this.attack%4]
  }
  get attackClip(): 'Heavy' | 'Leap' {
    if(this.phase===3)return this.attack%4===2?'Leap':'Heavy'
    return this.phase===2&&Math.floor(this.attack/3)%2===1?'Leap':'Heavy'
  }
  /** Act 1 cannot be shot past while a plate stands: his health stops here. */
  get floor() { return this.phase===1&&this.plates.some(h=>h>0)?MAX_HP*2/3+1:0 }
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
  debris: Debris[]=Array.from({length:6},()=>({active:false,x:8,y:3,z:11,age:0,duration:3,hp:2,lane:0,startX:8,startY:4.4,startZ:11}))
  onEvent: (event:Event)=>void=()=>{}
  get active() { return !['idle','won','lost','dying'].includes(this.state) }
  get vulnerable() { return this.state==='exposed'&&!this.shielded }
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
    if(this.state==='beam') return `EYE BEAM CHARGING — SHOOT HIS HEAD — ${this.required-this.stagger} HITS TO BREAK IT`
    if(this.state==='sweep') return 'EYE BEAM — BRACE FOR IMPACT!'
    if(this.state==='final') return 'FINAL ATTACK — FINISH HIM!'
    if(this.state==='transition') return this.phase===2?'PLASMA BARRAGE':'OVERDRIVE ENGAGED'
    if(this.state==='intro') return this.room===3?'THE OVERSEER HAS FOUND YOU':this.room===1?'CAPTURE BAY — SECURITY INBOUND':'INTRUDER DETECTED — SECURITY LOCKDOWN'
    if(this.state==='dying'||this.state==='won') return 'CONTAINMENT BROKEN'
    if(this.state==='lost') return 'SPECIMEN RECAPTURED'
    if(this.room===3&&this.shielded) return `SHIELDED — DESTROY THE PYLONS — ${this.pylons.filter(h=>h===0).length}/2`
    if(this.state==='barrage') return 'SHOOT THE INCOMING PLASMA'
    if(this.state==='exposed') return this.phase===1&&this.plates.some(h=>h>0)?'STAGGERED — SHOOT THE ARMOR PLATES!':this.phase===3?'STAGGERED — UNLOAD ON THE CORE!':'STAGGERED — UNLOAD ON HIM!'
    return this.phase===1?'BREAK HIS ATTACKS TO CRACK THE ARMOR':this.phase===3?'SHOOT THE CORE. BREAK HIS ATTACKS.':'SHOOT THE OVERSEER. BREAK HIS ATTACKS.'
  }
  change(state: State, seconds: number) { this.state=state; this.timer=seconds; this.stateDuration=seconds }
  clearDebris() { this.debris.forEach(d=>d.active=false) }
  clearEnemies() { this.enemies.forEach(e=>{e.active=false;e.respawn=0;e.hitPause=0}) }
  /** Everything loose in the room: plasma, guards, saucers. */
  clearField() { this.clearDebris();this.clearEnemies();this.saucers.forEach(s=>{s.active=false;s.acted=false}) }
  start(bossOnly=false) {
    this.generators=[4,4];this.room=bossOnly?3:1;this.spawned=0;this.defeated=0;this.spawnTimer=.3
    this.hp=MAX_HP;this.health=100;this.phase=1;this.ammo=MAGAZINE;this.reloadLeft=0;this.cooldown=0
    this.elapsed=0;this.shots=0;this.hits=0;this.score=0;this.attack=0;this.interrupts=0;this.stagger=0;this.slips=0;this.finalUsed=false;this.impactDone=false;this.barrageReleased=false
    this.lane=0;this.moves=0;this.plates=[PLATE_HP,PLATE_HP,PLATE_HP];this.pylons=[0,0];this.shielded=false;this.shields=0;this.saucerTimer=0;this.saucerNext=0
    this.feedback='';this.feedbackTime=0;this.combo=0;this.comboTimer=0;this.maxCombo=0;this.kills=0;this.headshots=0;this.perfects=0;this.reloadTried=false
    this.clearField();this.change('intro',2.8);this.onEvent('bell')
  }
  stop() { this.change('idle',0);this.clearField();this.reloadLeft=0;this.room=1;this.lane=0;this.shielded=false;this.breakCombo() }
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
    if(this.health===0) { this.onEvent('lose');this.change('lost',0);this.clearField();this.reloadLeft=0 }
  }
  damage(amount:number) {
    if(this.shielded) return
    this.hp=Math.max(this.floor,this.hp-amount)
    if(this.hp===0) { this.clearField();this.reloadLeft=0;this.change('dying',2.5);this.onEvent('bell');return }
    const next=this.hp<=MAX_HP/3?3:this.hp<=MAX_HP*2/3?2:1
    if(next>this.phase) {
      // A new act clears the room, and gives back some of the player's vitals for the longer fight.
      this.phase=next;this.clearField();this.stagger=0;this.health=Math.min(100,this.health+30);this.change('transition',2.4);this.onEvent('phase')
    } else if(this.phase===2&&this.shields===1&&this.hp<=MAX_HP/2) {
      this.raiseShield();this.change('recover',1.4)
    } else if(this.phase===3&&this.hp<=140&&!this.finalUsed) {
      this.finalUsed=true;this.clearField();this.change('final',6.5);this.onEvent('bell')
    }
  }
  /** He goes back to the middle of the platform and takes no damage until both pylons are shot out. */
  raiseShield() {
    this.shielded=true;this.shields++;this.pylons=[PYLON_HP,PYLON_HP];this.lane=0;this.stagger=0
    this.message('DESTROY THE PYLONS');this.onEvent('shield')
  }
  /** The next spot on his route, skipping the one he is already on. */
  private move() {
    let next=ROUTE[this.moves++%ROUTE.length]
    if(next===this.lane)next=ROUTE[this.moves++%ROUTE.length]
    this.lane=next
  }
  /** A broken attack: he is left open, and the player gets a full magazine to spend on him. */
  private counter() {
    this.interrupts++;this.slips=0;this.score+=Math.round(150*this.multiplier);this.ammo=MAGAZINE;this.reloadLeft=0
    this.message('COUNTER • MAGAZINE RESTORED');this.change('exposed',this.phase===1?3.4:2.8);this.onEvent('interrupt')
  }
  /** A shot on his body: an armour plate while he is staggered, his open core in the last act, or just him. */
  private hitBoss(target:string) {
    if(this.shielded) { this.onEvent('armor');this.message('SHIELDED • DESTROY THE PYLONS');return }
    const plate=target.startsWith('plate:')?Number(target.slice(6)):-1
    if(plate>=0&&this.phase===1&&this.plates[plate]>0&&this.vulnerable) {
      this.plates[plate]--
      if(this.plates[plate]>0) { this.land(20,'weak');this.message('ARMOR CRACKING');this.onEvent('hit');this.damage(12);return }
      // A plate that comes off takes a piece of him with it.
      const left=this.plates.filter(h=>h>0).length
      this.land(120,'kill');this.message(left===0?'ARMOR BROKEN':left===1?'1 PLATE LEFT':`${left} PLATES LEFT`);this.onEvent('plate');this.damage(PLATE_BREAK);return
    }
    if(this.floor>0&&this.hp<=this.floor) { this.onEvent('armor');this.message('ARMOR HOLDS • STAGGER HIM, THEN SHOOT THE PLATES');return }
    const head=target==='head',core=target==='core'&&this.phase===3
    const amount=this.vulnerable?(core?24:head?18:11):(core?12:head?9:4)
    if(head)this.headshots++
    this.land(head?35:core?30:10,head||core?'crit':this.vulnerable?'punish':'hit')
    this.message(head?'HEADSHOT':core?'CORE HIT':this.vulnerable?'PUNISH!':'HIT');this.onEvent(head||core?'crit':'hit');this.damage(amount)
  }
  shoot(target:Target) {
    if(!this.active||this.state==='intro'||this.state==='travel'||this.state==='transition'||this.reloadLeft>0||this.cooldown>0) return false
    if(this.ammo<=0) { this.reload();return false }
    this.ammo--;this.shots++;this.cooldown=.18;this.onEvent('shot')
    if(typeof target==='string'&&(target.startsWith('enemy:')||target.startsWith('skull:'))) {
      const head=target.startsWith('skull:'),e=this.enemies[Number(target.slice(6))]
      if(e?.active&&(this.state==='wave'||this.room===3)){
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
    } else if(typeof target==='string'&&target.startsWith('pylon:')) {
      const i=Number(target.slice(6))
      if(this.room===3&&this.shielded&&this.pylons[i]>0) {
        this.pylons[i]--
        if(this.pylons[i]>0) { this.land(15,'weak');this.onEvent('hit') }
        else {
          this.land(150,'kill');this.message('1 PYLON LEFT');this.onEvent('pylon')
          if(this.pylons.every(h=>h===0)) {
            // The shield falls and he is left open, with a fresh magazine to spend on him.
            this.shielded=false;this.clearDebris();this.ammo=MAGAZINE;this.reloadLeft=0
            this.message('MAGAZINE RESTORED');this.change('exposed',3.6);this.onEvent('breach')
          }
        }
      } else this.onEvent('armor')
    } else if(typeof target==='string'&&target.startsWith('saucer:')) {
      const s=this.saucers[Number(target.slice(7))]
      if(this.room===3&&s?.active&&s.age>=SAUCER_OPEN) {
        s.hp--
        if(s.hp>0) { this.land(15,'weak');this.onEvent('hit') }
        else { s.active=false;this.health=Math.min(100,this.health+10);this.land(200,'kill');this.message('VITALS +10');this.onEvent('downed') }
      } else this.breakCombo()
    } else if(typeof target==='number') {
      const d=this.debris[target]
      if(d?.active) { d.hp--;if(d.hp<=0) {d.active=false;this.land(75,'kill');this.message('PLASMA DESTROYED');this.onEvent('kill')} else {this.land(10,'hit');this.onEvent('hit')} }
      else this.breakCombo()
    } else if(!this.shielded&&((this.state==='windup'&&target===this.weak)||(this.state==='beam'&&target==='head'))) {
      // The glowing hand, or his eyes while the beam charges: enough hits there and the attack breaks.
      const charging=this.state
      this.stagger++;this.land(20,'weak');this.onEvent('hit');this.damage(10)
      if(this.state===charging&&this.stagger>=this.required)this.counter()
    } else if(this.room===3&&typeof target==='string') {
      this.hitBoss(target)
    } else if(target!==null) { this.onEvent('armor') }
    else this.breakCombo()
    if(this.ammo===0&&this.active) this.reload()
    return true
  }
  nextAttack() {
    this.attack++;this.stagger=0
    const kind=this.attackKind
    this.required=Math.max(2,(kind==='beam'?BEAM_HITS:this.phase===3?5:4)-this.slips)
    if(kind==='barrage') { this.change('barrage',6.2);this.barrageReleased=false;this.onEvent('bell') }
    else if(kind==='beam') { this.change('beam',this.phase===3?2.6:3);this.onEvent('charge') }
    else { this.weak=this.attack%2?'left':'right';this.change('windup',this.phase===1?3.2:this.phase===2?2.8:2.4);this.onEvent('charge') }
  }
  tickWeapon(dt:number) {
    this.cooldown=Math.max(0,this.cooldown-dt)
    if(this.reloadLeft>0) { this.reloadLeft=Math.max(0,this.reloadLeft-dt);if(this.reloadLeft===0) {this.ammo=MAGAZINE;this.onEvent('loaded')} }
  }
  /**
   * Guards: in from the side, a moment to spot the player, a run at the camera, a blow. The capture
   * bay and the command deck face down the room; the control room is turned a quarter of the way round.
   * False once a blow has ended the run.
   */
  private tickEnemies(dt:number) {
    const turned=this.room===2,far=this.room===3?6.3:7.2,near=this.room===3?3.6:3
    const eye={x:turned?2:8,z:turned?7:this.room===3?2:1.5}
    for(const e of this.enemies){if(!e.active||e.hitPause>0)continue;e.age+=dt;e.y=1.15
      const side=e.lane%2===0?-1:1,depth=far+Math.floor(e.lane/2)*.7
      const rush=e.fast?2.4:3.8,attackStart=1.65+rush
      const lateral=side*(3.8-1.2*clamp(e.age,0,1))
      const t=clamp((e.age-1.65)/rush,0,1)
      const across=e.age<1?lateral:side*2.6*(1-t)
      const forward=depth+(near-depth)*t
      e.x=turned?forward+ .5:8+across;e.z=turned?7-across:forward
      const facing=Math.atan2(eye.x-e.x,eye.z-e.z)*180/Math.PI
      const entryYaw=turned?(side<0?180:0):-side*90
      const turn=clamp((e.age-1)/.65,0,1),delta=((facing-entryYaw+540)%360)-180
      e.yaw=e.age<1?entryYaw:e.age<1.65?entryYaw+delta*turn:facing
      e.mode=e.age<1?'enter':e.age<1.65?'spot':e.age<attackStart?'rush':'attack';e.progress=t
      if(e.mode==='attack'&&!e.attackDone&&e.age-attackStart>=ATTACK_CONTACT.Heavy){e.attackDone=true;this.hurt(this.room===3?HURT.guard:15);if(!this.active)return false}
      if(e.age>=attackStart+ALIEN_CLIP_SECONDS.Heavy){e.active=false;e.respawn=.5;this.defeated++}
    }
    return true
  }
  /**
   * The saucers run on their own clock from act 2, whatever he is doing: one comes to the window,
   * hangs there long enough to be shot down, then beams a guard into the room and leaves. In act 3
   * it fires two bolts of plasma as well.
   */
  private tickSaucers(dt:number) {
    if(this.phase<2)return
    if(!this.saucers.some(s=>s.active)&&this.state!=='transition'&&this.state!=='final') {
      this.saucerTimer-=dt
      if(this.saucerTimer<=0&&this.enemies.filter(e=>e.active).length<2) {
        // It comes to the side he is not standing on, so he never hides it.
        const i=this.lane<0?1:this.lane>0?0:this.saucerNext
        this.saucerNext=1-i;this.saucerTimer=this.phase===3?11:15
        Object.assign(this.saucers[i],{active:true,hp:SAUCER_HP,age:0,acted:false});this.onEvent('saucer')
      }
    }
    this.saucers.forEach((s,i)=>{
      if(!s.active)return
      s.age+=dt
      if(s.age>=SAUCER_ACT&&!s.acted) {
        s.acted=true
        const guard=this.enemies.find(e=>!e.active&&e.respawn===0)
        if(guard)Object.assign(guard,{active:true,lane:i,fast:this.phase===3,hp:this.phase===3?3:2,progress:0,age:1,mode:'spot',attackDone:false,hitPause:0})
        if(this.phase===3) {
          const from=SAUCER_HOVER[i];let sent=0
          for(const d of this.debris) {
            if(d.active||sent===2)continue
            Object.assign(d,{active:true,x:from.x,y:from.y,z:from.z,startX:from.x,startY:from.y,startZ:from.z,age:0,duration:3.4+sent*.5,hp:2,lane:sent});sent++
          }
        }
        this.onEvent('drop')
      }
      if(s.age>=SAUCER_GONE)s.active=false
    })
  }
  tick(dt:number) {
    this.enemies.forEach(e=>{e.respawn=Math.max(0,e.respawn-dt);e.hitPause=Math.max(0,e.hitPause-dt)})
    this.feedbackTime=Math.max(0,this.feedbackTime-dt);this.tickWeapon(dt)
    if(this.comboTimer>0){this.comboTimer=Math.max(0,this.comboTimer-dt);if(this.comboTimer===0)this.combo=0}

    if(this.state==='dying') {
      this.timer-=dt
      if(this.timer<=0) {this.change('won',0);this.score+=Math.max(0,Math.round(420-this.elapsed))*10+this.health*20;this.best=Math.max(this.best,this.score);this.onEvent('win')}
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
      if(!this.tickEnemies(dt))return
      if(this.spawned===this.waveTotal&&!this.enemies.some(e=>e.active)){this.change(this.room===2?'shield':'travel',this.room===2?0:4.8);if(this.room===2){this.ammo=MAGAZINE;this.reloadLeft=0}this.onEvent('interrupt')}
      return
    }
    if(this.room===3&&this.state!=='intro') {
      if(!this.tickEnemies(dt))return
      this.tickSaucers(dt)
    }
    if(this.state==='barrage'&&!this.barrageReleased&&this.stateDuration-this.timer>=NOVA_RELEASE){
      this.barrageReleased=true
      // The plasma fans out from wherever he is standing.
      const count=this.phase===3?5:3,from=8+this.lane*LANE_WIDTH;let sent=0
      for(const d of this.debris) {
        if(d.active||sent===count)continue
        const x=clamp(from+(sent-(count-1)/2)*(6/(count-1)),2.6,13.4),y=4.4+(sent%2)*.7
        Object.assign(d,{active:true,x,y,z:11,startX:x,startY:y,startZ:11,age:0,duration:3.1+sent*.25,hp:2,lane:sent});sent++
      }
    }
    if(this.state==='slam'&&!this.impactDone&&this.stateDuration-this.timer>=ATTACK_CONTACT[this.attackClip]){
      this.impactDone=true;this.slips++;this.onEvent('impact');this.hurt(HURT.strike[this.phase]);if(!this.active)return
    }
    if(this.state==='sweep'&&!this.impactDone&&this.stateDuration-this.timer>=BEAM_CONTACT){
      this.impactDone=true;this.slips++;this.onEvent('impact');this.hurt(HURT.beam);if(!this.active)return
    }
    for(const d of this.debris) {
      if(!d.active) continue
      d.age+=dt;const t=clamp(d.age/d.duration,0,1)
      d.x=8+(d.startX-8)*(1-t);d.z=d.startZ+(2.4-d.startZ)*t;d.y=d.startY+(2.2+(d.lane%2)*.7-d.startY)*t
      if(t>=1) {d.active=false;this.hurt(HURT.plasma);if(!this.active)return}
    }
    if(this.timer>0) return
    switch(this.state) {
      case 'intro':if(this.room<3)this.change('wave',0);else this.change('recover',1.2);break
      case 'transition':if(this.phase===2)this.raiseShield();this.saucerTimer=this.phase===2?7:5;this.change('recover',1.2);break
      case 'recover':this.nextAttack();break
      case 'windup':this.impactDone=false;this.change('slam',ALIEN_CLIP_SECONDS[this.attackClip]);break
      // In overdrive a blow that lands runs straight on into his next attack, with no opening after it.
      case 'slam':if(this.phase===3)this.change('recover',.35);else this.change('exposed',2);break
      case 'barrage':if(this.shielded)this.change('recover',1.2);else this.change('exposed',this.phase===3?2.6:3);break
      case 'beam':this.impactDone=false;this.change('sweep',BEAM_SECONDS);this.onEvent('beam');break
      case 'sweep':this.change('exposed',2);break
      // He moves to a new spot each time he recovers from being open.
      case 'exposed':this.move();this.change('recover',1.1);break
      case 'final':this.onEvent('impact');this.hurt(100);break
    }
  }
}
