import ReactEcs,{ReactEcsRenderer,UiEntity,Label,Button} from '@dcl/sdk/react-ecs'
import {Color4} from '@dcl/sdk/math'
import {game,view,enter,leave,toggleMute,skipIntro,choosePlayers,reloadWeapon,coop} from './bellkeeper'
import {intro,introCaptions} from './intro'
import {RELOAD_TIME} from './boss-game'
const gold=Color4.create(.9,.78,.5,1),paper=Color4.create(.9,.92,.93,1),red=Color4.create(1,.08,.12,1),panel=Color4.create(.025,.03,.035,.94)
const hover=()=>{view.hoverUi=true},unhover=()=>{view.hoverUi=false}
function MenuChoice({label,action,icon,selected=false}:{label:string;action:()=>void;icon?:string;selected?:boolean}) {
  const accent=selected?gold:Color4.create(.34,.7,.76,1)
  return <UiEntity onMouseDown={action} uiTransform={{
    width:icon?'47%':'90%',height:icon?132:39,margin:4,alignItems:'center',justifyContent:'center',
    flexDirection:'column',borderWidth:2,borderColor:accent,pointerFilter:'block'
  }} uiBackground={{color:Color4.create(.035,.075,.11,.96)}}>
    {icon&&<UiEntity uiTransform={{width:144,height:72,pointerFilter:'none'}}
      uiBackground={{textureMode:'stretch',texture:{src:icon}}}/>}
    <Label value={label} color={selected?gold:paper} fontSize={icon?20:15}
      uiTransform={{width:'100%',height:32,pointerFilter:'none'}}/>
  </UiEntity>
}
export function setupBossUi() {
  ReactEcsRenderer.setUiRenderer(()=>(
    <UiEntity uiTransform={{width:'100%',height:'100%',positionType:'absolute',pointerFilter:'none'}}>
      {!view.awaitingIntro&&!view.intro&&!view.selectPlayers&&!view.coopLobby&&<UiEntity uiTransform={{width:'100%',height:'100%',positionType:'absolute',pointerFilter:'none'}}>
      {view.seated&&view.markVisible&&<UiEntity uiTransform={{positionType:'absolute',position:{left:view.markX-view.markSize/2,top:view.markY-view.markSize/2},width:view.markSize,height:view.markSize,borderWidth:3,borderColor:game.room<3||game.state==='windup'?red:gold,pointerFilter:'none'}}>
        <Label value={game.room<3?'! ATTACK !':game.state==='windup'?`BREAK • ${game.required-game.stagger}`:'SHOOT!'} fontSize={18} color={game.room<3||game.state==='windup'?red:gold} uiTransform={{positionType:'absolute',position:{top:-31,left:-60},width:view.markSize+120,height:27,pointerFilter:'none'}}/>
        <Label value={game.room<3?'SHOOT TO STOP':`${Math.max(0,game.timer).toFixed(1)}s`} fontSize={16} color={paper} uiTransform={{positionType:'absolute',position:{bottom:-29,left:-30},width:view.markSize+60,height:25,pointerFilter:'none'}}/>
      </UiEntity>}
      {view.seated&&game.state==='exposed'&&<UiEntity uiTransform={{positionType:'absolute',position:{top:194,left:'37%'},width:'26%',height:12,pointerFilter:'none'}} uiBackground={{color:panel}}><UiEntity uiTransform={{width:`${Math.max(0,game.timer/game.stateDuration*100)}%`,height:12,pointerFilter:'none'}} uiBackground={{color:gold}}/></UiEntity>}
      {view.seated&&view.hurt>0&&<UiEntity uiTransform={{positionType:'absolute',width:'100%',height:'100%',borderWidth:14,borderColor:Color4.create(.8,.08,.3,view.hurt),pointerFilter:'none'}}/>}
      <UiEntity uiTransform={{positionType:'absolute',position:{top:32,left:'24%'},width:'52%',height:105,flexDirection:'column',alignItems:'center'}} uiBackground={{color:panel}}>
        <Label value="A B D U C T E D !" color={gold} fontSize={27} uiTransform={{width:'100%',height:40}}/>
        <UiEntity uiTransform={{width:'92%',height:13}} uiBackground={{color:Color4.create(.16,.11,.1,1)}}><UiEntity uiTransform={{width:`${game.objectiveProgress*100}%`,height:'100%'}} uiBackground={{color:game.room===3?red:gold}}/></UiEntity>
        <Label value={game.objectiveLabel} color={paper} fontSize={15} uiTransform={{width:'100%',height:34}}/>
      </UiEntity>
      {view.seated&&game.active&&<Label value={game.prompt} fontSize={20} color={game.state==='exposed'?gold:paper} uiTransform={{positionType:'absolute',position:{top:155,left:'15%'},width:'70%',height:32}}/>}
      {view.seated&&(game.state==='windup'||game.state==='final')&&<UiEntity uiTransform={{positionType:'absolute',position:{top:194,left:'37%'},width:'26%',height:7}} uiBackground={{color:panel}}><UiEntity uiTransform={{width:`${Math.max(0,game.timer/game.stateDuration*100)}%`,height:7}} uiBackground={{color:gold}}/></UiEntity>}
      {view.seated&&game.combat&&<UiEntity
        uiTransform={{positionType:'absolute',position:{left:view.aimX*view.width-22,top:view.aimY*view.height-22},width:44,height:44,pointerFilter:'none'}}
        uiBackground={{textureMode:'stretch',texture:{src:'images/aim-reticle.png'},color:view.hit>0?red:view.target?gold:Color4.White()}}
      />}
      {view.seated&&<UiEntity uiTransform={{positionType:'absolute',position:{bottom:24,left:'24%'},width:'52%',height:95,flexDirection:'column',alignItems:'center'}} uiBackground={{color:panel}}>
        <Label value={`${coop.role==='off'?'VITALS':'TEAM VITALS'} ${game.health}   |   ${game.reloadLeft>0?'RELOADING':`AMMO ${game.ammo} / 12`}   |   SCORE ${game.score}`} color={paper} fontSize={20} uiTransform={{width:'100%',height:37}}/>
        {game.reloadLeft>0&&<UiEntity uiTransform={{width:'90%',height:4}} uiBackground={{color:red}}><UiEntity uiTransform={{width:`${(1-game.reloadLeft/RELOAD_TIME)*100}%`,height:4}} uiBackground={{color:gold}}/></UiEntity>}
        <UiEntity uiTransform={{height:44,flexDirection:'row',justifyContent:'center'}} onMouseEnter={hover} onMouseLeave={unhover}>
          <Button value="RELOAD [E]" variant="secondary" fontSize={14} uiTransform={{width:125,height:34,margin:4}} onMouseDown={reloadWeapon}/>
          <Button value="LEAVE [F]" variant="secondary" fontSize={14} uiTransform={{width:115,height:34,margin:4}} onMouseDown={leave}/>
          <Button value={view.muted?'UNMUTE':'MUTE'} variant="secondary" fontSize={14} uiTransform={{width:90,height:34,margin:4}} onMouseDown={toggleMute}/>
        </UiEntity>
      </UiEntity>}
      {view.seated&&game.active&&game.ammo<=3&&game.reloadLeft===0&&game.state!=='travel'&&<Label value="LOW AMMO — RELOAD [E]" color={gold} fontSize={18} uiTransform={{positionType:'absolute',position:{bottom:165,left:'25%'},width:'50%',height:28,pointerFilter:'none'}}/>}
      {view.seated&&game.feedbackTime>0&&<Label value={game.feedback} color={gold} fontSize={18} uiTransform={{positionType:'absolute',position:{bottom:135,left:'25%'},width:'50%',height:30}}/>}
      {view.hurt>0&&<Label value="YOU WERE HIT" color={red} fontSize={28} uiTransform={{positionType:'absolute',position:{top:'62%',left:'30%'},width:'40%',height:40}}/>}
      {view.seated&&view.calloutTime>0&&<Label value={view.callout} color={gold} fontSize={34} uiTransform={{positionType:'absolute',position:{top:'69%',left:'15%'},width:'70%',height:55}}/>}
      {(!view.seated||game.state==='won'||game.state==='lost')&&<UiEntity uiTransform={{positionType:'absolute',position:{bottom:view.seated?135:38,left:'25%'},width:'50%',height:235,flexDirection:'column',alignItems:'center'}} uiBackground={{color:panel}} onMouseEnter={hover} onMouseLeave={unhover}>
        <Label value={!view.seated?'THEY PICKED THE WRONG HUMAN.':game.state==='won'?`CONTAINMENT BROKEN  •  RANK ${game.rank}`:'SPECIMEN RECAPTURED'} color={gold} fontSize={23} uiTransform={{width:'100%',height:44}}/>
        <Label value={!view.seated?'Escape the capture bay and containment deck.\nTake down the Overseer.':`SCORE ${game.score}   •   ACCURACY ${game.accuracy}%\nTIME ${game.runTime}   •   COUNTERS ${game.interrupts}   •   BEST ${game.best}`} color={paper} fontSize={17} uiTransform={{width:'100%',height:62}}/>
        <Button value={!view.seated?'BREAK OUT [E]':'TRY AGAIN [E]'} variant="primary" fontSize={17} uiTransform={{width:290,height:42,margin:8}} onMouseDown={()=>enter()}/>
        <Button value="BOSS PRACTICE" variant="secondary" fontSize={15} uiTransform={{width:290,height:32,margin:4}} onMouseDown={()=>enter(true)}/>
        {!view.seated&&<Label value="HOLD CLICK: FIRE    E: RELOAD    F: LEAVE" color={paper} fontSize={13} uiTransform={{width:'100%',height:20}}/>}
      </UiEntity>}
      {view.fade>0&&<UiEntity uiTransform={{positionType:'absolute',width:'100%',height:'100%',alignItems:'center',justifyContent:'center'}} uiBackground={{color:Color4.create(.015,.01,.018,view.fade)}}>
        {view.fade>.75&&<Label value={game.room===1?'II  /  CONTROL ROOM':'III  /  THE OVERSEER'} fontSize={27} color={gold} uiTransform={{width:'100%',height:55}}/>}
      </UiEntity>}
      </UiEntity>}
      {(view.selectPlayers||view.coopLobby)&&<UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0},width:'100%',height:'100%',overflow:'hidden'}}>
        <UiEntity uiTransform={{
          positionType:'absolute',
          position:{left:(view.width-Math.max(view.width,view.height*1280/644))/2,top:(view.height-Math.max(view.height,view.width*644/1280))/2},
          width:Math.max(view.width,view.height*1280/644),height:Math.max(view.height,view.width*644/1280),pointerFilter:'none'
        }} uiBackground={{textureMode:'stretch',texture:{src:'images/player-select-cinematic.jpg'}}}/>
        <UiEntity uiTransform={{
          positionType:'absolute',position:{top:0,left:0},width:'100%',height:'100%',flexDirection:'column',alignItems:'center',justifyContent:'flex-end',padding:{bottom:38},pointerFilter:'none'
        }}>
          <UiEntity uiTransform={{width:'64%',maxWidth:620,padding:12,flexDirection:'column',alignItems:'center',borderWidth:1,borderColor:Color4.create(.29,.48,.55,1),pointerFilter:'block'}} uiBackground={{color:panel}}>
            <Label value="A B D U C T E D !" color={gold} fontSize={36} uiTransform={{width:'100%',height:49,pointerFilter:'none'}}/>
            {coop.stage==='countdown'?<Label value={String(Math.max(1,Math.ceil(coop.countdown)))} color={gold} fontSize={60} uiTransform={{width:'100%',height:84}}/>:
              <UiEntity uiTransform={{width:'100%',flexDirection:'row',justifyContent:'center'}}>
                <MenuChoice label="SOLO  [1]" action={()=>choosePlayers(1)} icon="images/player-1.png" selected={view.selectPlayers}/>
                <MenuChoice label="ONLINE CO-OP  [2]" action={()=>choosePlayers(2)} icon="images/player-2.png" selected={view.coopLobby}/>
              </UiEntity>}
            {view.coopLobby&&coop.role==='off'&&<UiEntity uiTransform={{width:'100%',flexDirection:'column',alignItems:'center'}}>
              <MenuChoice label="HOST GAME" action={()=>coop.host()}/>
              {coop.lobbies.slice(0,3).map(lobby=><MenuChoice label={'JOIN '+lobby.name} action={()=>coop.join(lobby)}/>)}
              {coop.lobbies.length===0&&<Label value="Your partner needs to be in this scene and realm." color={paper} fontSize={14} uiTransform={{width:'100%',height:28,pointerFilter:'none'}}/>}
            </UiEntity>}
            {coop.notice!==''&&coop.stage!=='countdown'&&<Label value={coop.notice} color={gold} fontSize={16} uiTransform={{width:'100%',height:32,pointerFilter:'none'}}/>}
          </UiEntity>
        </UiEntity>
        <UiEntity onMouseDown={leave} uiTransform={{positionType:'absolute',position:{bottom:14,right:22},width:120,height:32,pointerFilter:'block'}} uiBackground={{color:panel}}>
          <Label value="LEAVE [F]" color={paper} fontSize={14} uiTransform={{width:'100%',height:'100%',pointerFilter:'none'}}/>
        </UiEntity>
      </UiEntity>}
      {(view.awaitingIntro||(view.intro&&intro.mode==='loading'))&&<UiEntity uiTransform={{width:'100%',height:'100%',positionType:'absolute',pointerFilter:'none'}} uiBackground={{color:Color4.create(0,0,0,1)}}/>}
      {view.intro&&<UiEntity uiTransform={{width:'100%',height:'100%',positionType:'absolute',pointerFilter:'none'}}>
        {intro.mode==='fallback'&&<Label value={introCaptions[intro.fallbackShot]} fontSize={28} color={gold} uiTransform={{positionType:'absolute',position:{bottom:110,left:'15%'},width:'70%',height:55,pointerFilter:'none'}}/>}
        <Button value="SKIP INTRO [E]" variant="secondary" fontSize={16} uiTransform={{positionType:'absolute',position:{bottom:35,right:35},width:190,height:38}} onMouseDown={skipIntro}/>
        <Label value="F: LEAVE" color={paper} fontSize={13} uiTransform={{positionType:'absolute',position:{bottom:35,left:35},width:110,height:38,pointerFilter:'none'}}/>
      </UiEntity>}
    </UiEntity>
  ))
}

