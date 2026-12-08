import * as THREE from 'three';
import {categories} from './content';
import {drawIcon} from './icons';
import {drawTrophy} from '../trophyArt';
import {earnedTrophies} from '../trophies';
import {SETTINGS, currentItem, itemLabel, itemSub} from './state';
import {themeColors} from './themes';
import {ROUNDS} from './game';

// The XMB is laid out in PSP-sized logical units and drawn at 2× into a canvas that textures the screen mesh.
// Cache the menu and page overlay separately so animated menu labels stay beneath the incoming page.
// The soft backdrop redraws at 1×; cached text stays at 2× and pulses animate between the appropriate layers.
export const SCREEN_W=480, SCREEN_H=270;
// Frame pacing, in ms: 60 fps while something eases or has just changed (so input shows on the next frame), ~30 fps
// while the visitor is active but the menu is still, and ~12 fps for the idle waves. A warm frame costs about 2 ms of
// canvas work, and the 60 fps bursts only last as long as the easing (about a third of a second per move).
const MOVING_FRAME=1000/60, ACTIVE_FRAME=32, IDLE_FRAME=80, ACTIVE_FOR=4000;
const SCALE=2, FONT='Inter, "Helvetica Neue", Helvetica, Arial, sans-serif', P5_FONT='Anton, Impact, "Arial Narrow", sans-serif';
// Black Ops II's condensed capitals, self-hosted with Inter in styles.css; the canvas redraws once each has loaded.
const BO2_FONT='"Barlow Condensed", "Arial Narrow", Arial, sans-serif';
const CAT_X=118, CAT_Y=74, CAT_W=78, ROW_H=34, ITEM_Y=CAT_Y+64, ABOVE_Y=CAT_Y-44;
const EDITORIAL_FONT='Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';
const TEXT='#dadada', BRIGHT='#ffffff', MUTED='rgba(255,255,255,.62)', P5_RED='#e5191c';
// Standard detail pages share one left and right margin, and the body reads at 10 px on a 14 px line. Where a body is
// cut off by the header or footer it fades out over FADE units.
const MARGIN=32, BODY_TOP=64, BODY_BOTTOM=230, LINE_H=14, SCROLL_STEP=LINE_H*2, FADE=12;
// The footer row overlays share: links on the left, the ✕/○ hint on the right.
const FOOT_Y=248;
// An open folder slides its column this far left and lists its entries this far right of the folder icon.
const FOLDER_SHIFT=70, FOLDER_GAP=72;
// Clear outgoing Start/folder labels before revealing incoming text (~85 ms into opening).
// Progress-based stages also run backwards cleanly when a transition is interrupted.
const TEXT_FADE_OUT=.6, TEXT_FADE_IN=.7, SUBTEXT_FADE_AT=.65;
// Detail pages: the gap between a floated image and the text beside it, and between grid cards.
const FLOAT_GAP=12, GRID_GAP=8;
// GTA skin: a Vice City skyline along the horizon, as [x, width, height] blocks.
const SKYLINE=[[0,34,22],[30,20,40],[48,40,28],[86,16,56],[100,46,34],[150,26,18],[174,38,46],[210,22,30],[236,50,62],[284,30,24],
 [312,24,44],[334,44,30],[376,18,52],[392,40,26],[430,26,38],[454,30,20]], HORIZON=196;
// Black Ops II skin: Nuketown behind the menu, with the focused item in the game's orange.
const NUKETOWN='/experiences/bo2/nuketown.jpg', BO2_ORANGE='#ff7d1f', BO2_TEAL='#8fcfc8';
// Button Rush: the PSP's face-button colours, the sequence tiles' size and row, and when the clock turns red (ms left).
const FACE={triangle:'#4fd1a5',circle:'#ff6b72',cross:'#7eb4ff',square:'#f39ad6'};
const TILE=40, TILE_GAP=8, TILE_Y=146, HURRY=1500;
// A right button pops its tile for HIT_FOR ms: it swells and settles, and a ring in the button's colour spreads out.
const HIT_FOR=380;

const waves=[
 {y:172,amp:18,len:.008,speed:.22,width:42,alpha:.06},
 {y:180,amp:14,len:.012,speed:.35,width:26,alpha:.09},
 {y:190,amp:10,len:.018,speed:-.5,width:14,alpha:.11},
 {y:198,amp:7,len:.025,speed:.7,width:5,alpha:.16},
];

const clamp01=value=>Math.min(1,Math.max(0,value));
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));

function wrap(ctx,text,width){
 const lines=[];
 for(const paragraph of text.split('\n')){
  let line='';
  for(const word of paragraph.split(' ')){
   const next=line?`${line} ${word}`:word;
   if(line&&ctx.measureText(next).width>width){lines.push(line);line=word;}else line=next;
  }
  lines.push(line);
 }
 return lines;
}

// Lays a detail page out once as positioned ops (text runs, bullet dots, timeline rails, images and cards), y from the
// top of the body. A plain body is a single paragraph; its line breaks are kept. accent colours headings and the
// current timeline dot. An image floated left or right sits beside the blocks after it, which wrap line by line in
// the room left until they pass its bottom; images load later, so every box has a fixed size here.
export function layoutPage(ctx,{body,blocks},width,style){
 const {accent,headFont,headH}=style, headColor=style.headColor??accent;
 const family=style.fontFamily??FONT, bodySize=style.bodySize??10, bodyLineH=style.bodyLineH??LINE_H;
 const muted=style.muted??TEXT;
 // Skins set the timeline's roles (font, line height, case) and companies' colour; see pageStyle().
 const roleFont=style.roleFont??`600 11.5px ${family}`, roleCase=style.roleCase??(text=>text);
 const ops=[];let y=0, float=null;
 const beside=()=>float&&y<float.bottom?float:null;
 // How far a line starting now is pushed right by a left float, and how much narrower any float makes it.
 const indent=()=>beside()?.side==='left'?beside().w+FLOAT_GAP:0;
 const room=x=>width-x-(beside()?beside().w+FLOAT_GAP:0);
 const text=(value,x,font,color,lineH=bodyLineH,tracking=0)=>{
  ctx.font=font;ctx.letterSpacing=`${tracking}px`;
  for(const paragraph of value.split('\n')){
   let line='';
   const flush=()=>{ops.push({text:line,x:x+indent(),y,font,color,tracking});y+=lineH;line='';};
   for(const word of paragraph.split(' ')){
    const next=line?`${line} ${word}`:word;
    if(line&&ctx.measureText(next).width>room(x)){flush();line=word;}else line=next;
   }
   flush();
  }
  ctx.letterSpacing='0px';
 };
 // Nested columns and table cells use the same text wrapping and drawing operations as every page.
 const place=(page,dx,dy)=>page.ops.forEach(op=>ops.push({...op,x:op.x+dx,
  ...(op.y===undefined?{}:{y:op.y+dy}),...(op.rail?{y1:op.y1+dy,y2:op.y2+dy}:{})}));
 const bullet=(value,x)=>{
  if(style.listMarker==='bar')ops.push({rule:true,x:x+indent(),y:y+1,w:1.2,h:9,color:accent});
  else ops.push({dot:true,x:x+2+indent(),y:y+bodyLineH/2-1,r:1.3,color:style.editorial?muted:MUTED});
  text(value,x+(style.listMarker==='bar'?7:style.editorial?9:10),`${bodySize}px ${family}`,style.listColor??muted);
  y+=style.listGap??0;
 };
 const clear=()=>{if(float){y=Math.max(y,float.bottom);float=null;}};
 let floated=false;
 (blocks??[{type:'p',text:body??''}]).forEach((block,i)=>{
  // A floated image starts level with whatever follows it, so neither takes the usual gap between blocks.
  // Sections get a clear break above their heading; blocks within a section sit closer.
  if(i&&!floated&&!(block.type==='image'&&block.align))y+=block.type==='h'?(style.editorial?12:16):style.blockGap??(style.editorial?6:8);
  floated=false;
  if(block.type==='h'){text(block.text.toUpperCase(),0,headFont,headColor,headH,style.headingTracking??0);if(style.headingRule!==false){ops.push({rule:true,x:indent(),y,w:24,color:accent});y+=6;}else y+=style.editorial?6:2;}
  else if(block.type==='p')text(block.text,0,`${bodySize}px ${family}`,muted);
  else if(block.type==='list')block.items.forEach(item=>bullet(item,2));
  else if(block.type==='image'){
   if(block.align==='left'||block.align==='right'){
    clear();
    if(i)y+=12; // Separate a new image-and-text section from the preceding content.
    const w=Math.min(block.width??72,width/2), h=block.height??w;
    ops.push({image:true,src:block.src,x:block.align==='right'?width-w:0,y,w,h,fit:block.fit??'contain',align:block.align});
    float={side:block.align,w,bottom:y+h};floated=true;
   }else{
    clear();
    const h=block.height??Math.round(width*.4);
    ops.push({image:true,src:block.src,x:0,y,w:width,h,fit:block.fit??'cover',round:6});y+=h;
    if(block.caption){y+=4;text(block.caption,0,`8.5px ${FONT}`,'rgba(255,255,255,.6)',11);}
   }
  }
  else if(block.type==='columns'){
   clear();
   const gap=block.gap??GRID_GAP, available=width-gap*(block.items.length-1);
   const weight=block.items.reduce((sum,column)=>sum+(column.weight??1),0);
   let tallest=0,x=0;
   block.items.forEach(column=>{
    const columnWidth=available*(column.weight??1)/weight;
    const page=layoutPage(ctx,column,columnWidth,style);
    place(page,x,y);tallest=Math.max(tallest,page.height);x+=columnWidth+gap;
   });
   y+=tallest;
  }
  else if(block.type==='grid'){
   clear();
   const columns=block.columns??2, w=(width-GRID_GAP*(columns-1))/columns, imageH=block.imageHeight??Math.round(w*.45);
   for(let row=0;row<block.items.length;row+=columns){
    if(row)y+=GRID_GAP;
    let tallest=0;
    const cards=block.items.slice(row,row+columns).map((item,c)=>{
     const x=c*(w+GRID_GAP), card={card:true,x,y,w,h:0};if(block.variant!=='plain')ops.push(card);
     let at=y;
     if(item.image){ops.push({image:true,src:item.image,x,y,w,h:imageH,fit:item.fit??'cover',round:6,top:true});at+=imageH;}
     const inset=block.variant==='plain'?0:6;
     at+=inset;
     const plain=block.variant==='plain'&&!style.editorial;
     for(const [value,font,color,lineH] of [[plain?roleCase(item.title??''):item.title,style.editorial?`500 9px ${family}`:plain?roleFont:`600 10px ${family}`,style.ink??BRIGHT,style.editorial?11:plain?(style.roleH??15):13],
      [item.text,style.editorial?`8px ${family}`:plain?`500 9.5px ${family}`:`8.5px ${family}`,plain?(style.orgColor??TEXT):muted,style.editorial?10:plain?14:12]]){
      if(!value)continue;
      ctx.font=font;
      for(const line of wrap(ctx,value,w-inset*2)){ops.push({text:line,x:x+inset,y:at,font,color});at+=lineH;}
      at+=2;
     }
     tallest=Math.max(tallest,at+(style.editorial&&block.variant==='plain'?0:4)-y);
     return card;
    });
    cards.forEach(card=>{card.h=tallest;});
    y+=tallest;
   }
  }
  else if(block.type==='timeline'){
   if(block.layout==='grid'){
    clear();
    const periodWidth=width*.3, gutter=12, positionX=periodWidth+gutter;
    const labelFont=style.editorial?`bold 8px ${FONT}`:headFont, labelTracking=style.headingTracking??0;
    text('PERIOD',0,labelFont,headColor,12,labelTracking);
    ops.push({text:'ROLE / COMPANY',x:positionX,y:y-12,font:labelFont,color:headColor,tracking:labelTracking});
    y+=6;
    block.entries.forEach(entry=>{
     const period=layoutPage(ctx,{body:entry.when},periodWidth-4,{...style,...(style.editorial?{}:{muted:MUTED})});
     const position=layoutPage(ctx,{blocks:[{type:'grid',columns:1,variant:'plain',items:[{title:entry.role,text:entry.org}]},
      ...(entry.points?.length?[{type:'list',items:entry.points}]:[])]},width-positionX,style);
     const rowHeight=Math.max(period.height,position.height)+14;
     ops.push({rule:true,x:0,y,w:width,h:.6,color:style.editorial?'rgba(255,255,255,.25)':'rgba(255,255,255,.2)'});
     place(period,0,y+6);place(position,positionX,y+6);y+=rowHeight;
    });
    return;
   }
   let previous=null;
   block.entries.forEach((entry,j)=>{
    if(j)y+=16;
    const dotY=y+5;
    if(previous!==null)ops.push({rail:true,x:5,y1:previous+5,y2:dotY-5});
    ops.push({dot:true,x:5,y:dotY,r:3.4,color:entry.current?accent:BRIGHT,ring:!entry.current});
    previous=dotY;
    text(entry.when,18,`500 8.5px ${FONT}`,MUTED,13,.3);
    text(roleCase(entry.role),18,roleFont,BRIGHT,style.roleH??15);
    if(entry.org)text(entry.org,18,`500 9.5px ${FONT}`,style.orgColor??TEXT,14);
    y+=4;
    entry.points?.forEach(point=>bullet(point,18));
   });
  }
 });
 return {ops,height:Math.max(y,float?.bottom??0)};
}

export class XmbRenderer{
 constructor(reducedMotion){
  const layer=(width,height)=>{const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;return canvas.getContext('2d');};
  // out is the texture; ctx targets the cached menu or overlay while helpers draw; backdrop holds the waves.
  this.out=layer(SCREEN_W*SCALE,SCREEN_H*SCALE);this.canvas=this.out.canvas;
  this.ctx=layer(SCREEN_W*SCALE,SCREEN_H*SCALE);this.overlay=layer(SCREEN_W*SCALE,SCREEN_H*SCALE);this.backdrop=layer(SCREEN_W,SCREEN_H);
  // A detail page's scrolling body is drawn here first so its cut edges can fade out before it joins the overlay.
  this.page=layer(SCREEN_W*SCALE,SCREEN_H*SCALE);
  this.texture=new THREE.CanvasTexture(this.canvas);
  this.texture.colorSpace=THREE.SRGBColorSpace;
  // The texture is re-uploaded every frame and shown at about its own size, so mipmaps would cost more than they give.
  this.texture.generateMipmaps=false;this.texture.minFilter=THREE.LinearFilter;
  this.reduced=reducedMotion;
  this.state=null;this.bootAt=null;this.lastTime=0;this.dueAt=0;this.dirty=true;this.minute='';this.moving=false;this.activeUntil=0;this.pulses=[];
  // reveal fades in the categories other than Settings once a theme is picked; folder opens a folder item; start is
  // the Start screen, fading out once it is passed (null until the first state says where to begin).
  this.shown={cat:0,items:categories.map(()=>0),detail:0,photo:0,scroll:0,top:null,bottom:null,reveal:0,folder:0,sub:0,game:0,start:null};
  this.hits=[];this.maxScroll=0;this.photos=new Map();this.wrapped=new Map();this.hover=null;this.skin='xmb';
  this.loadFonts([`10px ${FONT}`,`600 10px ${FONT}`]);
 }
 // The canvas only uses a web font once it has loaded, and detail pages are laid out (and cached) with whatever was
 // measured, so once the fonts arrive drop the cached layouts and redraw.
 loadFonts(fonts){
  if(!document.fonts)return;
  Promise.all(fonts.map(font=>document.fonts.load(font))).then(()=>{this.wrapped.clear();this.dirty=true;this.poke();},()=>{});
 }
 setState(state){this.state=state;this.dirty=true;this.poke();}
 // 'xmb' is the PSP's own look; 'persona5' swaps the waves for a starburst and slashes and sets labels in Anton;
 // 'gta' puts a Vice City skyline on the horizon and outlines labels in black like San Andreas' subtitles;
 // 'bo2' shows Nuketown behind the menu and lights the focused item orange.
 // Anton is loaded by the page, but the canvas only picks it up once ready, so redraw when it is.
 setSkin(skin){
  if(skin===this.skin)return;
  this.skin=skin;this.dirty=true;this.poke();
  if(skin==='persona5')this.loadFonts([`20px ${P5_FONT}`]);
  if(skin==='bo2')this.loadFonts([`600 12px ${BO2_FONT}`,`700 12px ${BO2_FONT}`]);
 }
 get p5(){return this.skin==='persona5';}
 get gta(){return this.skin==='gta';}
 get bo2(){return this.skin==='bo2';}
 // San Andreas-style text: a thick black outline under the fill.
 outlined(ctx,text,x,y){ctx.save();ctx.lineWidth=3;ctx.lineJoin='round';ctx.strokeStyle='#000';ctx.strokeText(text,x,y);ctx.restore();ctx.fillText(text,x,y);}
 // Keeps the full frame rate for a while after the visitor does something.
 poke(){this.activeUntil=performance.now()+ACTIVE_FOR;}
 boot(now){if(this.bootAt===null){this.bootAt=now;this.dirty=true;}}
 // The mouse position in logical screen units (or null); clickable things under it get a glow.
 setHover(point){
  if(point?.x===this.hover?.x&&point?.y===this.hover?.y)return;
  this.hover=point?{x:point.x,y:point.y}:null;this.dirty=true;this.poke();
 }
 hovering(x,y,w,h){const p=this.hover;return !!p&&p.x>=x&&p.x<=x+w&&p.y>=y&&p.y<=y+h;}
 glow(x,y,radius){
  const ctx=this.ctx, light=ctx.createRadialGradient(x,y,0,x,y,radius);
  light.addColorStop(0,'rgba(255,240,215,.55)');light.addColorStop(1,'rgba(255,240,215,0)');
  ctx.save();this.noShadow();ctx.fillStyle=light;ctx.fillRect(x-radius,y-radius,radius*2,radius*2);ctx.restore();
 }
 // Returns the action under a point in logical screen units, if any.
 hitTest(x,y){
  for(let i=this.hits.length-1;i>=0;i--){const h=this.hits[i];if(x>=h.x&&x<=h.x+h.w&&y>=h.y&&y<=h.y+h.h)return h.action;}
  return null;
 }
 // Advances the animations and redraws when a frame is due; returns whether the texture was updated.
 tick(now){
  const state=this.state;if(!state)return false;
  const interval=this.dirty||this.moving?MOVING_FRAME:now<this.activeUntil?ACTIVE_FRAME:IDLE_FRAME;
  // dueAt keeps the average rate on screens whose refresh isn't a multiple of it (a 144 Hz screen alternates two and
  // three refreshes to average 60 fps); a frame up to 1 ms early counts as on time.
  if(now<this.dueAt+interval-1)return false;
  this.dueAt=now-this.dueAt<interval*2?this.dueAt+interval:now;
  const dt=Math.min(.1,(now-(this.lastTime||now))/1000);this.lastTime=now;
  const instant=this.reduced.matches, k=instant?1:1-Math.exp(-dt/.07), shown=this.shown;
  let moving=false;
  const ease=(object,key,target)=>{
   object[key]+=(target-object[key])*k;
   if(Math.abs(target-object[key])<.002)object[key]=target;else moving=true;
  };
  ease(shown,'cat',state.cat);
  state.item.forEach((target,i)=>ease(shown.items,i,target));
  // View changes are replacements, not cross-fades: never show the old menu
  // behind a newly opened page (or the old page over the returning menu).
  shown.detail=state.view==='detail'?1:0;
  shown.photo=state.view==='photo'?1:0;
  shown.game=state.view==='game'?1:0;
  // The game's clock and flashes move every frame.
  if(state.view==='game')moving=true;
  ease(shown,'scroll',state.scroll);
  ease(shown,'reveal',state.unlocked?1:0);
  shown.start??=state.started?0:1;
  ease(shown,'start',state.started?0:1);
  ease(shown,'folder',state.view==='folder'?1:0);
  ease(shown,'sub',state.sub??0);
  // Theme changes cross-fade the backdrop colours.
  const [top,bottom]=themeColors(state.theme).map(rgb);
  if(!shown.top){shown.top=top;shown.bottom=bottom;}
  [0,1,2].forEach(i=>{ease(shown.top,i,top[i]);ease(shown.bottom,i,bottom[i]);});
  const minute=new Date().toTimeString().slice(0,5);
  if(minute!==this.minute){this.minute=minute;this.dirty=true;}
  const booted=this.bootAt===null?0:instant?Infinity:(now-this.bootAt)/1000;
  if(booted<1.4)moving=true;
  // The frame that snaps to the target must replace the last eased cache too.
  const changed=this.dirty||moving||this.moving;
  this.moving=moving;
  if(instant&&!changed)return false;
  this.draw(instant?8:now/1000,booted,changed);
  this.dirty=false;this.texture.needsUpdate=true;
  return true;
 }
 photo(src){
  if(!this.photos.has(src)){
   const image=new Image(), entry={image,ok:false,failed:false};
   image.onload=()=>{entry.ok=true;this.dirty=true;};
   image.onerror=()=>{entry.failed=true;this.dirty=true;};
   image.src=src;this.photos.set(src,entry);
  }
  return this.photos.get(src);
 }
 draw(t,booted,changed){
  const out=this.out;
  out.setTransform(SCALE,0,0,SCALE,0,0);
  out.globalAlpha=1;out.globalCompositeOperation='source-over';
  out.fillStyle='#000';out.fillRect(0,0,SCREEN_W,SCREEN_H);
  if(booted<=0){this.hits=[];this.pulses=[];return;}
  this.background(t);
  out.globalAlpha=clamp01(booted/.8);out.drawImage(this.backdrop.canvas,0,0,SCREEN_W,SCREEN_H);out.globalAlpha=1;
  if(changed)this.foreground(booted);
  out.drawImage(this.ctx.canvas,0,0,SCREEN_W,SCREEN_H);
  this.pulse(t);
  if(this.shown.detail>0||this.shown.photo>0||this.shown.game>0)out.drawImage(this.overlay.canvas,0,0,SCREEN_W,SCREEN_H);
  this.pulse(t,true);
 }
 // Everything with blurred shadows: drawn into the cached layer, along with the hit areas.
 foreground(booted){
  const ctx=this.ctx, state=this.state, shown=this.shown;
  const clear=layer=>{
   layer.setTransform(1,0,0,1,0,0);layer.clearRect(0,0,layer.canvas.width,layer.canvas.height);
   layer.setTransform(SCALE,0,0,SCALE,0,0);
   layer.globalAlpha=1;layer.globalCompositeOperation='source-over';
  };
  clear(ctx);clear(this.overlay);
  this.hits=[];this.pulses=[];
  const menu=clamp01((booted-.7)/.6), overlay=Math.max(shown.detail,shown.photo,shown.game), start=shown.start;
  const progress=1-start, startAlpha=clamp01(1-progress/TEXT_FADE_OUT);
  const pageAlpha=clamp01((progress-TEXT_FADE_IN)/(1-TEXT_FADE_IN));
  this.status(menu);
  if(startAlpha>0)this.startScreen(menu*startAlpha,!state.started);
  this.menu(menu*(1-overlay)*pageAlpha,state.started&&state.view==='menu');
  this.folder(menu*(1-overlay)*pageAlpha,state.started&&state.view==='folder');
  // Page backgrounds and text must cover the outgoing menu's animated label.
  this.ctx=this.overlay;
  try{
   if(shown.detail>0)this.detail(shown.detail*menu,state.view==='detail');
   if(shown.photo>0)this.photoView(shown.photo*menu,state.view==='photo');
   if(shown.game>0)this.gameView(shown.game*menu,state.view==='game');
  }finally{this.ctx=ctx;}
 }
 // The focused item's label and the selected link glow in time; foreground() leaves them out and records them here.
 pulse(t,links=false){
  const ctx=this.out, beat=Math.sin(t*3.2);
  ctx.textAlign='left';ctx.textBaseline='middle';ctx.shadowOffsetX=ctx.shadowOffsetY=0;
  for(const p of this.pulses){
   if(!!p.link!==links)continue;
   ctx.globalAlpha=p.alpha;
   if(p.link){
    // The selected link fills in: white on the PSP, the menu orange in Black Ops II, a red plate in Persona 5.
    const fill=this.bo2?BO2_ORANGE:this.p5?P5_RED:'rgba(255,255,255,.94)', glow=this.bo2?'255,125,31':'255,255,255';
    ctx.beginPath();ctx.roundRect(p.x,p.y-11,p.width,22,this.bo2||this.p5?0:11);
    ctx.shadowColor=`rgba(${glow},${.35+.2*beat})`;ctx.shadowBlur=6*SCALE;ctx.fillStyle=fill;ctx.fill();
    ctx.shadowColor='transparent';ctx.shadowBlur=0;
    ctx.strokeStyle=ctx.fillStyle=this.p5?'#000':'#141417';drawIcon(ctx,p.icon??'link',p.x+12,p.y,10);
    ctx.font=this.linkFont();ctx.fillText(p.text,p.x+22,p.y+.5);
    if(p.trailingIcon)drawIcon(ctx,p.trailingIcon,p.x+p.width-11,p.y,8);
   }else{
    ctx.shadowColor=`rgba(255,255,255,${.45+.25*beat})`;ctx.shadowBlur=(4+3*beat)*SCALE;
    ctx.font=p.font;ctx.fillStyle=p.color??BRIGHT;
    if(p.outline){const glow=ctx.shadowColor;ctx.shadowColor='transparent';ctx.lineWidth=3;ctx.lineJoin='round';ctx.strokeStyle='#000';ctx.strokeText(p.text,p.x,p.y);ctx.shadowColor=glow;}
    ctx.fillText(p.text,p.x,p.y);
   }
  }
  ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.globalAlpha=1;
 }
 // Drawn at 1× into its own canvas and scaled up: the waves are soft, so a quarter of the pixels looks the same.
 background(t){
  const ctx=this.backdrop, color=channels=>`rgb(${channels.map(Math.round).join(',')})`, top=color(this.shown.top), bottom=color(this.shown.bottom);
  ctx.globalAlpha=1;
  const sky=ctx.createLinearGradient(0,0,0,SCREEN_H);sky.addColorStop(0,top);sky.addColorStop(1,bottom);
  ctx.fillStyle=sky;ctx.fillRect(0,0,SCREEN_W,SCREEN_H);
  if(this.p5){this.p5Background(t);return;}
  if(this.gta){this.gtaBackground(t);return;}
  if(this.bo2){this.bo2Background();return;}
  const glow=ctx.createRadialGradient(90,20,0,90,20,260);glow.addColorStop(0,'rgba(255,255,255,.16)');glow.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=glow;ctx.fillRect(0,0,SCREEN_W,SCREEN_H);
  ctx.globalCompositeOperation='lighter';
  waves.forEach((wave,i)=>{
   const edge=[];
   for(let x=-6;x<=SCREEN_W+6;x+=6)edge.push([x,wave.y+Math.sin(x*wave.len+t*wave.speed+i)*wave.amp+Math.sin(x*wave.len*2.3-t*wave.speed*.7+i*2)*wave.amp*.35]);
   ctx.beginPath();
   edge.forEach(([x,y],j)=>j?ctx.lineTo(x,y):ctx.moveTo(x,y));
   for(let j=edge.length-1;j>=0;j--){const [x,y]=edge[j];ctx.lineTo(x,y+wave.width*(.6+.4*Math.sin(x*.01+t*.3+i)));}
   ctx.closePath();ctx.fillStyle=`rgba(255,255,255,${wave.alpha})`;ctx.fill();
   ctx.beginPath();edge.forEach(([x,y],j)=>j?ctx.lineTo(x,y):ctx.moveTo(x,y));
   ctx.strokeStyle=`rgba(255,255,255,${wave.alpha*2.2})`;ctx.lineWidth=.6;ctx.stroke();
  });
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
 }
 // Persona 5: a slowly turning starburst, halftone dots fading across the top and two black slashes.
 p5Background(t){
  const ctx=this.backdrop, cx=390, cy=190, rays=18, turn=t*.12;
  ctx.fillStyle='rgba(0,0,0,.28)';
  for(let i=0;i<rays;i+=2){
   const a=turn+i/rays*Math.PI*2, b=turn+(i+1)/rays*Math.PI*2;
   ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+Math.cos(a)*600,cy+Math.sin(a)*600);ctx.lineTo(cx+Math.cos(b)*600,cy+Math.sin(b)*600);ctx.closePath();ctx.fill();
  }
  ctx.fillStyle='rgba(0,0,0,.35)';
  for(let y=6;y<70;y+=9)for(let x=6;x<300;x+=9){
   const r=2.6*(1-x/300)*(1-y/90);
   if(r>.3){ctx.beginPath();ctx.arc(x+(y/9%2)*4.5,y,r,0,Math.PI*2);ctx.fill();}
  }
  ctx.fillStyle='rgba(0,0,0,.78)';
  ctx.beginPath();ctx.moveTo(0,206);ctx.lineTo(SCREEN_W,150);ctx.lineTo(SCREEN_W,186);ctx.lineTo(0,236);ctx.closePath();ctx.fill();
  ctx.fillStyle='rgba(255,255,255,.85)';
  ctx.beginPath();ctx.moveTo(0,240);ctx.lineTo(SCREEN_W,190);ctx.lineTo(SCREEN_W,193);ctx.lineTo(0,244);ctx.closePath();ctx.fill();
 }
 // GTA: a low sun, the skyline in silhouette and the bay below it, with a slow shimmer on the water.
 gtaBackground(t){
  const ctx=this.backdrop, sun=ctx.createRadialGradient(330,HORIZON-6,0,330,HORIZON-6,120);
  sun.addColorStop(0,'rgba(255,236,190,.55)');sun.addColorStop(1,'rgba(255,236,190,0)');
  ctx.fillStyle=sun;ctx.fillRect(0,0,SCREEN_W,SCREEN_H);
  ctx.fillStyle='rgba(8,52,84,.62)';
  for(const [x,w,h] of SKYLINE)ctx.fillRect(x,HORIZON-h,w,h);
  ctx.fillStyle='rgba(255,226,150,.45)';
  for(const [x,w,h] of SKYLINE)for(let y=HORIZON-h+5;y<HORIZON-4;y+=7)for(let wx=x+4;wx<x+w-4;wx+=7)if((wx*7+y*3)%5<2)ctx.fillRect(wx,y,2,1.5);
  const bay=ctx.createLinearGradient(0,HORIZON,0,SCREEN_H);bay.addColorStop(0,'rgba(6,92,130,.9)');bay.addColorStop(1,'rgba(3,38,64,.95)');
  ctx.fillStyle=bay;ctx.fillRect(0,HORIZON,SCREEN_W,SCREEN_H-HORIZON);
  ctx.fillStyle='rgba(255,255,255,.18)';
  for(let i=0;i<14;i++){const y=HORIZON+6+i*5, x=(i*67+t*(8+i))%(SCREEN_W+60)-30;ctx.fillRect(x,y,26+i*2,1);}
 }
 // Black Ops II: Nuketown (scaled to cover once, then reused), shaded darker on the menu side, like the game's
 // menus over a map. Until the image arrives the theme gradient shows.
 bo2Background(){
  const ctx=this.backdrop, entry=this.photo(NUKETOWN);
  if(entry.ok){
   if(!this.nuketown){
    const {naturalWidth:w,naturalHeight:h}=entry.image, scale=Math.max(SCREEN_W/w,SCREEN_H/h), cover=document.createElement('canvas');
    cover.width=SCREEN_W;cover.height=SCREEN_H;
    cover.getContext('2d').drawImage(entry.image,(SCREEN_W-w*scale)/2,(SCREEN_H-h*scale)/2,w*scale,h*scale);
    this.nuketown=cover;
   }
   ctx.drawImage(this.nuketown,0,0);
  }
  const shade=ctx.createLinearGradient(0,0,SCREEN_W,0);
  shade.addColorStop(0,'rgba(0,0,0,.78)');shade.addColorStop(.55,'rgba(0,0,0,.55)');shade.addColorStop(1,'rgba(0,0,0,.3)');
  ctx.fillStyle=shade;ctx.fillRect(0,0,SCREEN_W,SCREEN_H);
 }
 // A black jagged plate with a white offset shadow, like the page wheel's tag, behind a focused P5 label.
 p5Plate(x,y,width,height){
  const ctx=this.ctx, shape=(dx,dy)=>{
   ctx.beginPath();ctx.moveTo(x+dx,y-height*.55+dy);ctx.lineTo(x+width+dx,y-height*.62+dy);ctx.lineTo(x+width-4+dx,y+dy);ctx.lineTo(x+width+3+dx,y+height*.55+dy);ctx.lineTo(x+3+dx,y+height*.5+dy);ctx.closePath();
  };
  ctx.save();this.noShadow();
  ctx.fillStyle=BRIGHT;shape(2.5,2.5);ctx.fill();
  ctx.fillStyle='#000';shape(0,0);ctx.fill();
  ctx.restore();
 }
 shadow(blur=3){const ctx=this.ctx;ctx.shadowColor='rgba(0,0,0,.65)';ctx.shadowBlur=blur*SCALE;ctx.shadowOffsetX=ctx.shadowOffsetY=SCALE;}
 noShadow(){const ctx=this.ctx;ctx.shadowColor='transparent';ctx.shadowBlur=ctx.shadowOffsetX=ctx.shadowOffsetY=0;}
 status(alpha,compact=false){
  if(alpha<=0)return;
  const ctx=this.ctx, now=new Date();
  const hours=now.getHours()%12||12, label=`${now.getMonth()+1}/${now.getDate()}  ${hours}:${String(now.getMinutes()).padStart(2,'0')} ${now.getHours()<12?'AM':'PM'}`;
  ctx.globalAlpha=alpha;ctx.font=compact?`7px ${EDITORIAL_FONT}`:`10px ${FONT}`;ctx.textBaseline='middle';ctx.textAlign='left';
  const width=ctx.measureText(label).width, x=SCREEN_W-width-44, y=9;
  this.shadow(2);ctx.strokeStyle='rgba(218,218,218,.8)';ctx.lineWidth=.8;
  if(!compact){ctx.beginPath();ctx.moveTo(SCREEN_W,y);ctx.lineTo(x+3,y);ctx.arcTo(x,y,x,y+3,3);ctx.lineTo(x,y+13);ctx.arcTo(x,y+16,x+3,y+16,3);ctx.lineTo(SCREEN_W,y+16);ctx.stroke();}
  ctx.fillStyle=TEXT;ctx.fillText(label,x+7,y+8.5);
  const bx=SCREEN_W-30;ctx.strokeRect(bx,y+4.5,17,8);ctx.fillRect(bx+17.5,y+6.5,1.6,4);ctx.fillRect(bx+2,y+6.5,13,4);
  this.noShadow();ctx.globalAlpha=1;
 }
 menu(alpha,interactive){
  if(alpha<=0)return;
  const ctx=this.ctx, state=this.state, shown=this.shown, open=shown.folder;
  ctx.textBaseline='middle';
  categories.forEach((category,c)=>{
   // Until a theme is picked only Settings shows. An open folder slides its column left and fades the others.
   const visible=alpha*(c===SETTINGS?1:shown.reveal)*(c===state.cat?1:1-open);
   const offset=c-shown.cat, x=CAT_X+offset*CAT_W-open*FOLDER_SHIFT, near=clamp01(1-Math.abs(offset));
   if(visible<=.01||x<-CAT_W||x>SCREEN_W+CAT_W)return;
   const live=interactive&&(c===SETTINGS||state.unlocked);
   ctx.globalAlpha=visible*(.6+.35*near);
   if(live&&this.hovering(x-CAT_W/2,CAT_Y-24,CAT_W,46))this.glow(x,CAT_Y,26);
   ctx.strokeStyle=BRIGHT;this.shadow(3);
   drawIcon(ctx,category.icon,x,CAT_Y,30*(.8+.2*near));
   if(near>0){
    ctx.globalAlpha=visible*near;ctx.fillStyle=TEXT;ctx.textAlign='center';
    if(this.p5){ctx.font=`13px ${P5_FONT}`;ctx.fillText(category.label.toUpperCase(),x,CAT_Y+28);}
    else if(this.gta){ctx.font=`bold 11px ${FONT}`;ctx.fillStyle=BRIGHT;this.outlined(ctx,category.label,x,CAT_Y+27);}
    else if(this.bo2){ctx.font=`700 12px ${BO2_FONT}`;ctx.letterSpacing='1px';ctx.fillStyle=BRIGHT;ctx.fillText(category.label.toUpperCase(),x,CAT_Y+27);ctx.letterSpacing='0px';}
    else{ctx.font=`11px ${FONT}`;ctx.fillText(category.label,x,CAT_Y+27);}
   }
   if(live)this.hits.push({x:x-CAT_W/2,y:CAT_Y-24,w:CAT_W,h:46,action:{type:'FOCUS',cat:c}});
   // Clear the outgoing item column before another column can occupy its text area.
   const column=clamp01(1-Math.abs(offset)/.45);
   if(column>0)this.items(category,c,x,visible*column,live&&c===state.cat,c===state.cat?open:0);
  });
  this.noShadow();ctx.globalAlpha=1;
 }
 // open is how far this column's folder is open: the other items fade and the folder keeps only its icon.
 items(category,c,x,alpha,interactive,open=0){
  const position=this.shown.items[c], focused=this.state.item[c], labels=clamp01(1-open/TEXT_FADE_OUT);
  category.items.forEach((item,i)=>{
   const d=i-position;
   // Items above the focused one tuck in above the category bar, crossing it with a fade.
   const y=d>=0?ITEM_Y+d*ROW_H:d>-1?ITEM_Y+d*(ITEM_Y-ABOVE_Y):ABOVE_Y+(d+1)*ROW_H;
   if(y<-ROW_H||y>SCREEN_H+ROW_H)return;
   const near=clamp01(1-Math.abs(d)), fade=d<0&&d>-1?Math.abs(d+.5)*2:1, keep=i===focused?1:labels;
   if(keep<=.01)return;
   this.row(item,x,y,{near,alpha:alpha*fade*(.7+.3*near)*keep,subAlpha:alpha*fade*near,labelAlpha:i===focused?labels:1,focused:i===focused&&near>.5,
    hit:interactive&&fade>.5?(i===focused?{type:'CONFIRM'}:{type:'FOCUS',cat:c,item:i}):null});
  });
 }
 // The Start screen every visit opens on: a pulsing START over the backdrop, and the whole screen starts on a tap.
 startScreen(alpha,interactive){
  const ctx=this.ctx, y=SCREEN_H/2-10;
  ctx.globalAlpha=alpha;ctx.textBaseline='middle';
  ctx.font=`bold 22px ${FONT}`;
  const label='START', width=ctx.measureText(label).width;
  if(interactive&&this.hovering(0,0,SCREEN_W,SCREEN_H))this.glow(SCREEN_W/2,y,70);
  this.pulses.push({text:label,x:SCREEN_W/2-width/2,y,font:ctx.font,alpha});
  this.noShadow();ctx.fillStyle='rgba(255,255,255,.45)';ctx.fillRect(SCREEN_W/2-60,y+18,120,.6);
  this.shadow(2);ctx.font=`9px ${FONT}`;ctx.fillStyle=TEXT;ctx.textAlign='center';
  ctx.fillText('Press ✕, ↵ or tap the screen',SCREEN_W/2,y+32);
  this.noShadow();ctx.globalAlpha=1;
  if(interactive)this.hits.push({x:0,y:0,w:SCREEN_W,h:SCREEN_H,action:{type:'CONFIRM'}});
 }
 // An open folder lists its entries to the right of its icon, the focused one level with it, like the PSP's.
 folder(alpha,interactive){
  const open=this.shown.folder, entries=currentItem(this.state)?.folder;
  if(alpha<=0||open<=.01||!entries)return;
  const ctx=this.ctx, state=this.state, x=CAT_X-FOLDER_SHIFT+FOLDER_GAP+(1-open)*24;
  if(interactive)this.hits.push({x:0,y:ITEM_Y-ROW_H/2,w:x-22,h:ROW_H,action:{type:'BACK'}});
  const reveal=clamp01((open-TEXT_FADE_IN)/(1-TEXT_FADE_IN));
  if(reveal<=.01)return;
  entries.forEach((entry,i)=>{
   const d=i-this.shown.sub, y=ITEM_Y+d*ROW_H, near=clamp01(1-Math.abs(d));
   if(y<CAT_Y-ROW_H||y>SCREEN_H+ROW_H)return;
   this.row(entry,x,y,{near,alpha:alpha*reveal*(.7+.3*near),subAlpha:alpha*reveal*near,focused:i===state.sub&&near>.5,
    hit:interactive?(i===state.sub?{type:'CONFIRM'}:{type:'FOCUS',sub:i}):null});
  });
  if(interactive){
   // Only theme folders have something to apply; Trophies is just for looking.
   ctx.globalAlpha=alpha*reveal;this.hint(entries.some(entry=>entry.theme)?'✕ Apply   ○ Back':'○ Back',true);
  }
  this.noShadow();ctx.globalAlpha=1;
 }
 // One menu row: icon, label (pulsing when focused) and subtitle, plus its hit box when hit is an action.
 row(item,x,y,{near,alpha,subAlpha,labelAlpha=1,focused,hit}){
  const ctx=this.ctx;
  ctx.globalAlpha=alpha;
  if(hit&&this.hovering(x-18,y-ROW_H/2,SCREEN_W-x+18,ROW_H))this.glow(x,y,22);
  ctx.strokeStyle=BRIGHT;this.shadow(3);
  // Trophies are drawn in their own metal, greyed out until earned.
  if(item.trophy)drawTrophy(ctx,item.grade,x,y,28*(.7+.3*near),!earnedTrophies().has(item.trophy));
  else drawIcon(ctx,item.icon,x,y,24*(.7+.3*near));
  if(labelAlpha>.01){
   ctx.globalAlpha=alpha*labelAlpha;ctx.textAlign='left';ctx.fillStyle=near>.5?BRIGHT:TEXT;
   ctx.font=this.p5?`${13+2*near}px ${P5_FONT}`:this.bo2?`600 ${13+near}px ${BO2_FONT}`:`${this.gta?'bold ':''}${11+near}px ${FONT}`;
   // Persona 5's taller label and its plate (with the plate's offset shadow) need more room above the subtitle.
   const sub=itemSub(this.state,item), lift=this.p5?8:5, labelY=sub?y-lift*near:y, subY=y+(this.p5?3+7*near:8);
   const text=itemLabel(this.state,item), label=this.p5?text.toUpperCase():text;
   if(focused){
    if(this.p5)this.p5Plate(x+20,labelY,ctx.measureText(label).width+14,sub?16:20);
    this.pulses.push({text:label,x:x+26,y:labelY,font:ctx.font,alpha:ctx.globalAlpha,outline:this.gta,color:this.bo2?BO2_ORANGE:undefined});
   }
   else if(this.gta)this.outlined(ctx,label,x+26,labelY);
   else ctx.fillText(label,x+26,labelY);
   const subVisible=clamp01((near-SUBTEXT_FADE_AT)/(1-SUBTEXT_FADE_AT));
   if(sub&&subVisible>.01){this.shadow(2);ctx.globalAlpha=subAlpha*labelAlpha*subVisible;ctx.fillStyle=TEXT;ctx.font=`8.5px ${FONT}`;ctx.fillText(sub,x+26,subY);}
  }
  if(hit)this.hits.push({x:x-18,y:y-ROW_H/2,w:SCREEN_W-x+18,h:ROW_H,action:hit});
 }
 // Each skin's type for standard detail pages: the title (and whether it's in capitals), the subtitle colour and the
 // options layoutPage sets the body with. The PSP's own look is Inter throughout, with quiet grey section labels.
 pageStyle(){
  if(this.p5)return {title:`18px ${P5_FONT}`,upper:true,sub:TEXT,
   layout:{accent:P5_RED,headFont:`13px ${P5_FONT}`,headH:17,roleFont:`14px ${P5_FONT}`,roleH:17,roleCase:text=>text.toUpperCase()}};
  if(this.bo2)return {title:`700 19px ${BO2_FONT}`,upper:true,titleLs:'1px',sub:BO2_TEAL,
   layout:{accent:BO2_ORANGE,headFont:`700 11px ${BO2_FONT}`,headH:14,headingTracking:1.2,roleFont:`700 13px ${BO2_FONT}`,roleH:16,roleCase:text=>text.toUpperCase(),orgColor:BO2_TEAL}};
  return {title:`600 16px ${FONT}`,sub:MUTED,layout:{accent:BRIGHT,headFont:`600 8px ${FONT}`,headH:12,headColor:MUTED,headingTracking:1.2,headingRule:false}};
 }
 linkFont(){return this.bo2?`600 11px ${BO2_FONT}`:`500 10px ${FONT}`;}
 // Draws a page body into its own layer, erases whatever falls outside the band from top down view units, fades the
 // band's top and bottom edges where there is more to scroll to, then lays the result over the overlay.
 body(ops,x,y,top,view,fadeTop,fadeBottom){
  const ctx=this.ctx, page=this.page, bottom=top+view;
  page.setTransform(1,0,0,1,0,0);page.clearRect(0,0,page.canvas.width,page.canvas.height);page.setTransform(SCALE,0,0,SCALE,0,0);
  page.globalAlpha=1;page.globalCompositeOperation='source-over';page.textBaseline='top';page.textAlign='left';
  this.ctx=page;
  try{this.noShadow();this.drawPage(ops,x,y,top,bottom);}finally{this.ctx=ctx;}
  page.globalCompositeOperation='destination-out';page.fillStyle='#000';
  page.fillRect(0,0,SCREEN_W,top);page.fillRect(0,bottom,SCREEN_W,SCREEN_H-bottom);
  const fade=(from,to)=>{const g=page.createLinearGradient(0,from,0,to);g.addColorStop(0,'rgba(0,0,0,1)');g.addColorStop(1,'rgba(0,0,0,0)');page.fillStyle=g;page.fillRect(0,Math.min(from,to),SCREEN_W,FADE);};
  if(fadeTop)fade(top,top+FADE);
  if(fadeBottom)fade(bottom,bottom-FADE);
  page.globalCompositeOperation='source-over';
  ctx.drawImage(page.canvas,0,0,SCREEN_W,SCREEN_H);
 }
 detail(alpha,interactive){
  const ctx=this.ctx, state=this.state, item=categories[state.cat].items[state.item[state.cat]], {title,links=[]}=item.detail??{};
  if(!title)return;
  const editorial=item.detail.presentation==='editorial';
  const ink=editorial&&!this.p5&&!this.gta&&!this.bo2?'#fff5f1':BRIGHT;
  const muted=editorial?'#dacbce':TEXT;
  const accent=this.p5?P5_RED:this.bo2?BO2_ORANGE:this.gta&&editorial?'#ec6fae':editorial?'#f3d7d4':BRIGHT;
  let bodyTop=BODY_TOP, actionY=item.detail.linksPosition==='header'?37:FOOT_Y;
  ctx.globalAlpha=alpha;
  if(editorial&&!this.p5&&!this.gta&&!this.bo2){
   const colors=themeColors(state.theme),crimson=state.theme==='crimson';
   const gradient=ctx.createLinearGradient(0,0,0,SCREEN_H);
   gradient.addColorStop(0,crimson?'#642a30':colors[0]);
   gradient.addColorStop(.52,crimson?'#26090f':colors[1]);
   gradient.addColorStop(1,crimson?'#17080e':'#080b12');ctx.fillStyle=gradient;
  }else if(editorial||this.p5)ctx.fillStyle=this.p5?(editorial?'rgba(12,0,0,.85)':'rgba(12,0,0,.74)'):'rgba(0,0,0,.8)';
  else{
   // Standard pages: a scrim that deepens towards the bottom, so body text reads over the waves without a shadow.
   const scrim=ctx.createLinearGradient(0,0,0,SCREEN_H);
   scrim.addColorStop(0,this.bo2?'rgba(3,5,6,.8)':'rgba(0,0,0,.52)');scrim.addColorStop(1,this.bo2?'rgba(3,5,6,.9)':'rgba(0,0,0,.72)');
   ctx.fillStyle=scrim;
  }
  ctx.fillRect(0,0,SCREEN_W,SCREEN_H);
  for(const image of item.detail.backgroundImages??[])this.pageImage({...image,fit:'contain'},image.x,image.y);
  if(editorial){
   if(!this.editorialFontRequested){
    this.editorialFontRequested=true;
    document.fonts?.load(`500 24px ${EDITORIAL_FONT}`).then(()=>{this.wrapped.clear();this.dirty=true;this.poke();},()=>{});
   }
   this.noShadow();
   ctx.strokeStyle=ink;drawIcon(ctx,item.detail.icon??item.icon,34,16,11);
   ctx.font=`500 7.5px ${EDITORIAL_FONT}`;ctx.fillStyle=ink;ctx.textBaseline='middle';ctx.textAlign='left';ctx.fillText(item.detail.pageLabel??item.label,45,16);
   this.status(alpha,true);ctx.globalAlpha=alpha;
   ctx.textAlign='left';ctx.textBaseline='top';
   ctx.font=`600 6.8px ${EDITORIAL_FONT}`;ctx.fillStyle=this.p5?ink:accent;ctx.letterSpacing='.9px';ctx.fillText((item.detail.sub??item.sub??'').toUpperCase(),30,36);ctx.letterSpacing='0px';
   if(this.p5){
    ctx.fillStyle=P5_RED;ctx.beginPath();ctx.moveTo(27,47);ctx.lineTo(263,43);ctx.lineTo(258,78);ctx.lineTo(25,80);ctx.closePath();ctx.fill();
   }
   ctx.fillStyle=this.gta?accent:ink;
   if(this.p5){
    // Anton's ink extends above Canvas's 'top' baseline. Fit the actual glyph bounds inside the banner.
    const heading=title.toUpperCase();ctx.save();ctx.textBaseline='alphabetic';ctx.font=`25px ${P5_FONT}`;
    const measured=ctx.measureText(heading), inkHeight=(measured.actualBoundingBoxAscent??25)+(measured.actualBoundingBoxDescent??0);
    const size=25*Math.min(1,220/Math.max(1,measured.width),26/Math.max(1,inkHeight));ctx.font=`${size}px ${P5_FONT}`;
    const fitted=ctx.measureText(heading), ascent=fitted.actualBoundingBoxAscent??size, descent=fitted.actualBoundingBoxDescent??0;
    ctx.fillText(heading,34,49+ascent+(26-ascent-descent)/2);ctx.restore();
   }else{
    ctx.font=`500 24px ${EDITORIAL_FONT}`;ctx.fillText(title,30,47);
   }
   ctx.font=`9px ${EDITORIAL_FONT}`;ctx.fillStyle=muted;
   const intro=wrap(ctx,item.detail.intro??'',318);let introBottom=81;
   for(const line of intro){ctx.fillText(line,30,introBottom);introBottom+=11;}
   actionY=introBottom-10; // Align the button bottom with the introduction’s last line box.
   const divider=introBottom+7;ctx.fillStyle='rgba(255,255,255,.16)';ctx.fillRect(30,divider,412,.5);bodyTop=divider+10;
  }else{
   // Icon, title and subtitle on the page margin, then a divider (Black Ops II adds its orange tick and marker).
   const style=this.pageStyle(), sub=item.detail.sub??item.sub, titleY=sub?28:32;
   if(this.p5){ctx.fillStyle=P5_RED;ctx.beginPath();ctx.moveTo(0,12);ctx.lineTo(SCREEN_W*.62,8);ctx.lineTo(SCREEN_W*.58,50);ctx.lineTo(0,52);ctx.closePath();ctx.fill();}
   if(this.bo2){ctx.fillStyle=BO2_ORANGE;ctx.fillRect(MARGIN-12,20,3,26);}
   ctx.strokeStyle=BRIGHT;this.shadow(2);drawIcon(ctx,item.detail.icon??item.icon,MARGIN+10,32,20);
   ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillStyle=BRIGHT;ctx.font=style.title;
   if(style.titleLs)ctx.letterSpacing=style.titleLs;
   ctx.fillText(style.upper?title.toUpperCase():title,MARGIN+30,titleY);ctx.letterSpacing='0px';
   if(sub){ctx.fillStyle=style.sub;ctx.font=`8.5px ${FONT}`;ctx.fillText(sub,MARGIN+30,titleY+15);}
   this.noShadow();
   ctx.fillStyle=this.bo2?'rgba(143,207,200,.28)':'rgba(255,255,255,.2)';ctx.fillRect(MARGIN,54,SCREEN_W-MARGIN*2,.6);
   if(this.bo2){ctx.fillStyle=BO2_ORANGE;ctx.fillRect(MARGIN,53.6,28,1.4);}
  }
  const key=`${item.id}:${this.skin}`;
  const bodyX=editorial?30:MARGIN, bodyWidth=editorial?SCREEN_W-68:SCREEN_W-MARGIN*2-14;
  if(!this.wrapped.has(key))this.wrapped.set(key,layoutPage(ctx,item.detail,bodyWidth,editorial?{
   accent:this.p5?ink:accent, headFont:`600 7px ${this.p5?P5_FONT:EDITORIAL_FONT}`, headH:10,
   editorial:true,fontFamily:EDITORIAL_FONT,bodySize:9,bodyLineH:12,ink,muted,headingTracking:.55,headingRule:false,listMarker:'bar',listGap:10,listColor:ink,...item.detail.bodyStyle}
   :this.pageStyle().layout));
  const headerLinks=editorial||item.detail.linksPosition==='header';
  // Standard pages keep one body band whether or not they have footer links, so the hint never sits on the text.
  const page=this.wrapped.get(key), view=editorial?240-bodyTop:BODY_BOTTOM-BODY_TOP, total=page.height+(editorial?0:12);
  this.maxScroll=Math.ceil(Math.max(0,total-view)/SCROLL_STEP);
  const scroll=this.shown.scroll*SCROLL_STEP;
  this.body(page.ops,bodyX,bodyTop+(editorial?0:6)-scroll,bodyTop,view,scroll>1,total>view&&scroll<this.maxScroll*SCROLL_STEP-1);
  if(this.maxScroll>0){
   const track=view-8, thumb=Math.max(18,track*view/total), progress=Math.min(1,this.shown.scroll/this.maxScroll), barX=editorial?SCREEN_W-24:SCREEN_W-MARGIN-2;
   ctx.fillStyle='rgba(255,255,255,.12)';ctx.beginPath();ctx.roundRect(barX,bodyTop+4,2,track,1);ctx.fill();
   ctx.fillStyle=this.bo2?BO2_ORANGE:'rgba(255,255,255,.75)';ctx.beginPath();ctx.roundRect(barX,bodyTop+4+(track-thumb)*progress,2,thumb,1);ctx.fill();
  }
  ctx.textBaseline='middle';ctx.font=this.linkFont();
  const linkLabel=link=>link.label;
  const linkWidth=link=>ctx.measureText(linkLabel(link)).width+32+(link.trailingIcon?14:0);
  const actionsRight=editorial?442:SCREEN_W-MARGIN; // Match the divider and body width.
  let x=headerLinks?actionsRight-links.reduce((sum,link)=>sum+linkWidth(link)+8,0)+8:MARGIN;
  const y=headerLinks?actionY:FOOT_Y;
  links.forEach((link,i)=>{
   const width=linkWidth(link), selected=i===state.link, label=linkLabel(link);
   if(interactive&&this.hovering(x,y-12,width,24))this.glow(x+width/2,y,width*.7);
   if(selected)this.pulses.push({link:true,text:label,icon:link.icon,trailingIcon:link.trailingIcon,x,y,width,alpha:ctx.globalAlpha});
   else{
    ctx.beginPath();ctx.roundRect(x,y-11,width,22,this.bo2||this.p5?0:11);
    ctx.strokeStyle=this.bo2?'rgba(143,207,200,.55)':'rgba(255,255,255,.5)';ctx.lineWidth=.8;ctx.stroke();
    ctx.strokeStyle=ctx.fillStyle=TEXT;drawIcon(ctx,link.icon??'link',x+12,y,10);
    ctx.textAlign='left';ctx.fillText(label,x+22,y+.5);
    if(link.trailingIcon)drawIcon(ctx,link.trailingIcon,x+width-11,y,8);
   }
   if(interactive)this.hits.push({x,y:y-12,w:width,h:24,action:{type:'CONFIRM',link:i}});
   x+=width+8;
  });
  this.hint(links.length?'✕ Open   ○ Back':'○ Back',interactive);
  ctx.globalAlpha=1;
 }
 // Draws a laid-out page at (x, y), skipping ops outside the visible band from top to bottom.
 drawPage(ops,x,y,top,bottom){
  const ctx=this.ctx;
  for(const op of ops){
   if(op.rail){ctx.fillStyle='rgba(255,255,255,.3)';ctx.fillRect(x+op.x-.4,y+op.y1,.8,op.y2-op.y1);continue;}
   const at=y+op.y;
   if(at+(op.h??0)<top-16||at>bottom+4)continue;
   if(op.card){
    ctx.save();ctx.shadowColor='transparent';ctx.beginPath();ctx.roundRect(x+op.x,at,op.w,op.h,6);
    ctx.fillStyle='rgba(255,255,255,.07)';ctx.fill();ctx.lineWidth=.6;ctx.strokeStyle='rgba(255,255,255,.18)';ctx.stroke();ctx.restore();
    continue;
   }
   if(op.image){this.pageImage(op,x+op.x,at);continue;}
   if(op.rule){ctx.fillStyle=op.color;ctx.globalAlpha*=.7;ctx.fillRect(x+op.x,at,op.w,op.h??1);ctx.globalAlpha/=.7;}
   else if(op.dot){
    ctx.beginPath();ctx.arc(x+op.x,at,op.r,0,Math.PI*2);
    if(op.ring){ctx.strokeStyle=op.color;ctx.lineWidth=1.1;ctx.stroke();}else{ctx.fillStyle=op.color;ctx.fill();}
   }
   else{ctx.font=op.font;ctx.fillStyle=op.color;ctx.letterSpacing=`${op.tracking??0}px`;ctx.fillText(op.text,x+op.x,at);ctx.letterSpacing='0px';}
  }
 }
 // An image box on a detail page: contain fits the whole picture (a logo, pushed to its float's side), cover fills the
 // box and crops. A soft placeholder shows until it loads (photo() redraws once it does) or if it's missing.
 pageImage(op,x,y){
  const ctx=this.ctx, entry=this.photo(op.src);
  ctx.save();ctx.shadowColor='transparent';
  ctx.beginPath();
  if(op.top)ctx.roundRect(x,y,op.w,op.h,[op.round,op.round,0,0]);else ctx.roundRect(x,y,op.w,op.h,op.round??0);
  if(!entry.ok){
   if(op.fit==='cover'||entry.failed){ctx.fillStyle='rgba(255,255,255,.06)';ctx.fill();}
   ctx.restore();return;
  }
  ctx.clip();
  const {naturalWidth:w,naturalHeight:h}=entry.image, scale=(op.fit==='cover'?Math.max:Math.min)(op.w/w,op.h/h), dw=w*scale, dh=h*scale;
  const dx=op.align==='right'?op.w-dw:op.align==='left'?0:(op.w-dw)/2;
  ctx.drawImage(entry.image,x+dx,y+(op.h-dh)/2,dw,dh);
  ctx.restore();
 }
 hint(label,interactive){
  const ctx=this.ctx;
  ctx.font=this.bo2?`600 10px ${BO2_FONT}`:`500 9px ${FONT}`;ctx.textAlign='right';ctx.textBaseline='middle';ctx.fillStyle=TEXT;this.shadow(2);
  if(this.bo2)ctx.letterSpacing='.8px';
  ctx.fillText(this.bo2?label.toUpperCase():label,SCREEN_W-MARGIN,FOOT_Y);this.noShadow();ctx.letterSpacing='0px';
  if(interactive)this.hits.push({x:SCREEN_W-MARGIN-80,y:FOOT_Y-10,w:88,h:24,action:{type:'BACK'}});
 }
 photoView(alpha,interactive){
  const ctx=this.ctx, state=this.state, items=categories[state.cat].items, item=items[state.item[state.cat]];
  if(!item.photo)return;
  // Only the photos count: items like Leave a memo share the column but the photo view steps past them.
  const photos=items.filter(entry=>entry.photo), place=photos.indexOf(item);
  ctx.globalAlpha=alpha;ctx.fillStyle='rgba(0,0,0,.92)';ctx.fillRect(0,0,SCREEN_W,SCREEN_H);
  const entry=this.photo(item.photo), area={x:20,y:10,w:SCREEN_W-40,h:222};
  if(entry.ok){
   const {naturalWidth:w,naturalHeight:h}=entry.image, scale=Math.min(area.w/w,area.h/h);
   ctx.drawImage(entry.image,area.x+(area.w-w*scale)/2,area.y+(area.h-h*scale)/2,w*scale,h*scale);
  }else{
   ctx.strokeStyle=TEXT;drawIcon(ctx,'camera',SCREEN_W/2,area.y+area.h/2-12,40);
   ctx.fillStyle=TEXT;ctx.font=`9px ${FONT}`;ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.fillText(entry.failed?`Add a photo at public${item.photo}`:'Loading…',SCREEN_W/2,area.y+area.h/2+24);
  }
  ctx.font=`500 11px ${FONT}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=BRIGHT;this.shadow(2);
  ctx.fillText(item.caption??item.label,SCREEN_W/2,FOOT_Y);
  ctx.font=`500 9px ${FONT}`;ctx.fillStyle=MUTED;ctx.textAlign='left';ctx.fillText(`${place+1} / ${photos.length}`,MARGIN,FOOT_Y);
  if(photos.length>1){ctx.font=`20px ${FONT}`;ctx.textAlign='center';ctx.fillText('‹',10,area.y+area.h/2);ctx.fillText('›',SCREEN_W-10,area.y+area.h/2);}
  this.noShadow();
  if(interactive){
   this.hits.push({x:0,y:0,w:SCREEN_W,h:SCREEN_H,action:{type:'BACK'}});
   if(photos.length>1)this.hits.push({x:0,y:0,w:70,h:SCREEN_H-30,action:{type:'LEFT'}},{x:SCREEN_W-70,y:0,w:70,h:SCREEN_H-30,action:{type:'RIGHT'}});
  }
  this.hint('○ Back',interactive);
  ctx.globalAlpha=1;
 }
 // Button Rush (game.js): the title card with its key legend, a "Round n" card, then the round's sequence as tiles
 // with the next one lit and its clock as a draining bar, and the time's-up and cleared cards.
 gameView(alpha,interactive){
  const ctx=this.ctx, game=this.state.game, now=performance.now();
  if(!game)return;
  const rounds=ROUNDS.length, round=ROUNDS[game.round], accent=this.p5?P5_RED:this.bo2?BO2_ORANGE:BRIGHT;
  ctx.globalAlpha=alpha;ctx.fillStyle=this.p5?'rgba(12,0,0,.74)':this.bo2?'rgba(3,5,6,.82)':'rgba(0,0,0,.6)';ctx.fillRect(0,0,SCREEN_W,SCREEN_H);
  // A wrong button flashes the screen red and shakes the tiles.
  const miss=game.missAt?clamp01(1-(now-game.missAt)/350):0;
  if(miss>0){ctx.fillStyle=`rgba(220,30,40,${.3*miss})`;ctx.fillRect(0,0,SCREEN_W,SCREEN_H);}
  const style=this.pageStyle();
  ctx.strokeStyle=BRIGHT;this.shadow(2);drawIcon(ctx,'game',MARGIN+10,32,20);
  ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillStyle=BRIGHT;ctx.font=style.title;
  if(style.titleLs)ctx.letterSpacing=style.titleLs;
  ctx.fillText(style.upper?'BUTTON RUSH':'Button Rush',MARGIN+30,32);ctx.letterSpacing='0px';
  this.noShadow();ctx.fillStyle=this.bo2?'rgba(143,207,200,.28)':'rgba(255,255,255,.2)';ctx.fillRect(MARGIN,54,SCREEN_W-MARGIN*2,.6);
  const centre=(text,y,font,color=BRIGHT)=>{ctx.font=font;ctx.fillStyle=color;ctx.textAlign='center';ctx.fillText(text,SCREEN_W/2,y);};
  const big=size=>this.p5?`${size+4}px ${P5_FONT}`:this.bo2?`700 ${size+4}px ${BO2_FONT}`:`600 ${size}px ${FONT}`;
  this.shadow(2);
  if(game.status==='title'){
   this.controlsGuide();
  }
  else if(game.status==='ready'||game.status==='play'){
   const left=game.status==='play'?Math.max(0,game.endsAt-now):round.time, hurry=left<HURRY;
   ctx.fillStyle='rgba(255,255,255,.15)';ctx.fillRect(MARGIN,70,SCREEN_W-MARGIN*2,4);
   ctx.fillStyle=hurry?'#ff4d4d':accent;ctx.fillRect(MARGIN,70,(SCREEN_W-MARGIN*2)*left/round.time,4);
   ctx.font=`9px ${FONT}`;ctx.fillStyle=TEXT;ctx.textAlign='left';ctx.fillText(`Round ${game.round+1} / ${rounds}`,MARGIN,84);
   ctx.textAlign='right';ctx.fillStyle=hurry?'#ff8080':TEXT;ctx.fillText(`${(left/1000).toFixed(1)} s`,SCREEN_W-MARGIN,84);
   if(game.status==='ready'){
    centre(this.p5?`ROUND ${game.round+1}`:`Round ${game.round+1}`,136,big(26),accent);
   }else{
    this.tiles(game.seq,game.pos,TILE_Y,miss>0?Math.sin(now/18)*4*miss:0,game.hitAt?(now-game.hitAt)/HIT_FOR:1);
    centre(`${game.pos} / ${game.seq.length}`,TILE_Y+44,`9.5px ${FONT}`,TEXT);
   }
  }
  else if(game.status==='lost'){
   centre(this.p5?'TIME\'S UP':'Time\'s up',118,big(24));
   centre(`You reached round ${game.round+1} of ${rounds}.`,144,`10px ${FONT}`,TEXT);
  }
  else{
   centre(this.p5?'ALL ROUNDS CLEARED':'All rounds cleared!',128,big(22),accent);
  }
  this.noShadow();
  const card=game.status==='title'||game.status==='lost'||game.status==='won';
  // On the cards, tapping the screen starts (or retries); the hint in the corner always leaves.
  if(interactive&&card)this.hits.push({x:0,y:0,w:SCREEN_W,h:SCREEN_H,action:{type:'CONFIRM'}});
  ctx.globalAlpha=alpha;
  this.hint({title:'✕ Start   ○ Back',lost:'✕ Retry   ○ Back',won:'✕ Play again   ○ Back'}[game.status]??'Home  Quit',interactive);
  ctx.globalAlpha=1;
 }
 // Keyboard clusters mirror the physical PSP controls. Drawn in logical screen units so the guide
 // stays crisp on the screen texture and shares the active skin without downloading an image.
 controlsGuide(){
  const ctx=this.ctx;
  ctx.save();this.noShadow();
  const accent=this.p5?P5_RED:this.bo2?BO2_ORANGE:this.gta?'#ec6fae':themeColors(this.state.theme)[0];
  const edge=this.p5?BRIGHT:this.bo2?BO2_ORANGE:this.gta?'#76d9ec':'#b4cce2';
  const angular=this.p5||this.bo2;
  const box=(x,y,w,h,r=5)=>{
   ctx.beginPath();
   if(angular){
    const cut=this.p5?5:3;
    ctx.moveTo(x+cut,y);ctx.lineTo(x+w,y);ctx.lineTo(x+w,y+h-cut);
    ctx.lineTo(x+w-cut,y+h);ctx.lineTo(x,y+h);ctx.lineTo(x,y+cut);ctx.closePath();
   }else ctx.roundRect(x,y,w,h,r);
  };
  const label=(text,x,y,size=9,color=BRIGHT)=>{
   ctx.font=this.p5?`${size+2}px ${P5_FONT}`:`bold ${size}px ${FONT}`;
   ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,x,y);
  };
  label('MATCH THE SEQUENCE. BEAT THE CLOCK.',240,71,9);
  box(24,86,432,126,12);ctx.fillStyle=this.p5?'rgba(0,0,0,.85)':'rgba(8,13,22,.68)';ctx.fill();
  ctx.lineWidth=this.p5?1.5:.8;ctx.strokeStyle=edge;ctx.stroke();
  // A small inset title breaks the top rule, like a console's control diagram.
  box(196,80,88,15,3);ctx.fillStyle=accent;ctx.fill();label('CONTROLS',240,88,8.5);
  ctx.fillStyle=this.gta?'#ec6fae':accent;ctx.fillRect(239.5,104,1,91);
  const key=(text,x,y)=>{
   box(x-10,y-10,20,20,4);
   const fill=ctx.createLinearGradient(x,y-10,x,y+10);
   fill.addColorStop(0,this.p5?'#3b1115':'#283444');fill.addColorStop(1,'#0b1019');
   ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=edge;ctx.lineWidth=1;ctx.stroke();
   label(text,x,y+.5,12);
  };
  // Inverted-T keyboard arrangements, with the same top / left / bottom / right mapping as the PSP.
  const keyboard=(x,letters)=>{
   key(letters[0],x,124);
   letters.slice(1).forEach((letter,i)=>key(letter,x+(i-1)*23,147));
  };
  keyboard(76,['W','A','S','D']);keyboard(292,['I','J','K','L']);
  label('=',122,139,16,edge);label('=',338,139,16,edge);
  // One continuous D-pad outline, with four directional arrows.
  const x=180,y=139,arm=12,reach=28;
  ctx.beginPath();ctx.moveTo(x-arm,y-reach);ctx.lineTo(x+arm,y-reach);
  ctx.lineTo(x+arm,y-arm);ctx.lineTo(x+reach,y-arm);ctx.lineTo(x+reach,y+arm);
  ctx.lineTo(x+arm,y+arm);ctx.lineTo(x+arm,y+reach);ctx.lineTo(x-arm,y+reach);
  ctx.lineTo(x-arm,y+arm);ctx.lineTo(x-reach,y+arm);ctx.lineTo(x-reach,y-arm);
  ctx.lineTo(x-arm,y-arm);ctx.closePath();
  ctx.fillStyle='#111b28';ctx.fill();ctx.strokeStyle=edge;ctx.lineWidth=1.2;ctx.stroke();
  [['up',0,-18],['left',-18,0],['down',0,18],['right',18,0]].forEach(([button,dx,dy])=>this.glyph(button,x+dx,y+dy,5));
  // The face buttons keep their recognisable colours in every skin, as in the live game.
  [['triangle',0,-22],['square',-22,0],['cross',0,22],['circle',22,0]].forEach(([button,dx,dy])=>{
   const x=396+dx,y=139+dy;
   ctx.beginPath();ctx.arc(x,y,12,0,Math.PI*2);ctx.fillStyle='#101824';ctx.fill();
   ctx.strokeStyle=edge;ctx.lineWidth=.9;ctx.stroke();this.glyph(button,x,y,6);
  });
  const badge=(text,x)=>{
   box(x-48,184,96,17,4);ctx.fillStyle=accent;ctx.globalAlpha*=.25;ctx.fill();
   ctx.globalAlpha/= .25;ctx.strokeStyle=edge;ctx.lineWidth=.7;ctx.stroke();label(text,x,192.5,8);
  };
  badge('DIRECTION',132);badge('FACE BUTTONS',348);
  ctx.font=`8px ${FONT}`;ctx.fillStyle=TEXT;ctx.textAlign='center';
  ctx.fillText('Arrow keys also work · X / O = K / L · Or click the PSP buttons',240,228);
  ctx.restore();
 }
 // A row of sequence tiles centred on y: done ones dimmed, the next one lit and a little larger. hit (0→1) is how far
 // the last right button's pop has played: its tile swells and fades back, and a ring in its colour spreads out.
 tiles(seq,pos,y,shake,hit=1){
  const ctx=this.ctx, x0=(SCREEN_W-seq.length*(TILE+TILE_GAP)+TILE_GAP+TILE)/2+shake;
  seq.forEach((button,i)=>{
   const x=x0+i*(TILE+TILE_GAP), next=i===pos, popping=i===pos-1&&hit<1;
   const pop=popping?Math.sin(Math.PI*Math.min(1,hit*1.6))*8:0, size=(next?TILE+4:TILE)+pop;
   ctx.save();
   if(popping){
    const ring=TILE/2+hit*TILE*.55;
    ctx.save();ctx.globalAlpha*=(1-hit)*.9;ctx.lineWidth=2.2*(1-hit)+.4;ctx.strokeStyle=FACE[button]??BRIGHT;
    ctx.beginPath();ctx.roundRect(x-ring,y-ring,ring*2,ring*2,8+hit*10);ctx.stroke();ctx.restore();
   }
   if(i<pos)ctx.globalAlpha*=popping?1-.7*hit:.3;
   ctx.beginPath();ctx.roundRect(x-size/2,y-size/2,size,size,8);
   ctx.fillStyle=next?'rgba(255,255,255,.2)':'rgba(0,0,0,.4)';ctx.fill();
   if(next){ctx.shadowColor='rgba(255,255,255,.7)';ctx.shadowBlur=8*SCALE;ctx.shadowOffsetX=ctx.shadowOffsetY=0;}
   ctx.lineWidth=next?1.6:.8;ctx.strokeStyle=next?BRIGHT:'rgba(255,255,255,.4)';ctx.stroke();
   this.noShadow();this.glyph(button,x,y,size*.3);
   ctx.restore();
  });
 }
 // A PSP button's symbol centred on (x, y), r across: the face buttons in their colours, the D-pad as white arrows.
 glyph(button,x,y,r){
  const ctx=this.ctx;
  ctx.save();ctx.translate(x,y);ctx.lineWidth=Math.max(1.2,r*.22);ctx.lineJoin=ctx.lineCap='round';
  ctx.strokeStyle=ctx.fillStyle=FACE[button]??BRIGHT;
  ctx.beginPath();
  if(button==='triangle'){ctx.moveTo(0,-r);ctx.lineTo(r*.95,r*.7);ctx.lineTo(-r*.95,r*.7);ctx.closePath();ctx.stroke();}
  else if(button==='circle'){ctx.arc(0,0,r*.85,0,Math.PI*2);ctx.stroke();}
  else if(button==='cross'){ctx.moveTo(-r*.75,-r*.75);ctx.lineTo(r*.75,r*.75);ctx.moveTo(r*.75,-r*.75);ctx.lineTo(-r*.75,r*.75);ctx.stroke();}
  else if(button==='square'){ctx.rect(-r*.75,-r*.75,r*1.5,r*1.5);ctx.stroke();}
  else{
   ctx.rotate({up:0,right:Math.PI/2,down:Math.PI,left:-Math.PI/2}[button]);
   ctx.moveTo(0,-r);ctx.lineTo(r*.9,r*.15);ctx.lineTo(r*.38,r*.15);ctx.lineTo(r*.38,r*.9);ctx.lineTo(-r*.38,r*.9);ctx.lineTo(-r*.38,r*.15);ctx.lineTo(-r*.9,r*.15);ctx.closePath();ctx.fill();
  }
  ctx.restore();
 }
 dispose(){this.texture.dispose();}
}
