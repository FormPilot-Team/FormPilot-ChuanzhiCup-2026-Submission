/* Artwork only. The supplied model renders replace textures, while every
   controller, reach calculation, option and game rule stays in the original. */
export async function install({Scene,texture,Phaser,cards}) {
 const base=new URL('./',import.meta.url),images={};
 await Promise.all(['tree','apple','basket','meadow','player-basket','player-basket-front'].map(async key=>{
  const im=new Image();im.crossOrigin='anonymous';im.src=new URL('orchard-'+key+(key==='meadow'?'.jpg':'.png'),base);await im.decode();images[key]=im;
 }));
 const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('orchard.css',base);document.head.append(css);
 const ellipse=(c,x,y,rx,ry,col)=>{c.fillStyle=col;c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fill()};
 const cover=(c,im,w,h)=>{const scale=Math.max(w/im.width,h/im.height);c.drawImage(im,(w-im.width*scale)/2,(h-im.height*scale)/2,im.width*scale,im.height*scale)};
 // Preserve the model's shape, then add a warm directional key and subtle
 // occlusion around each overlapping crown to make the 3D forms read clearly.
 function detailedTree(source){
  const cv=document.createElement('canvas');cv.width=source.width;cv.height=source.height;
  const cx=cv.getContext('2d');cx.filter='saturate(.82) contrast(1.10) brightness(1.03)';cx.drawImage(source,0,0);cx.filter='none';
  cx.save();cx.globalCompositeOperation='source-atop';
  const blobs=[[.41,.12,.18,.13],[.25,.25,.18,.14],[.57,.23,.17,.13],[.17,.36,.16,.13],[.40,.35,.21,.16],[.70,.35,.16,.13],[.25,.49,.18,.13],[.53,.50,.20,.15],[.79,.52,.15,.13]];
  for(const [u,v,rx0,ry0] of blobs){
   const x=u*cv.width,y=v*cv.height,rx=rx0*cv.width,ry=ry0*cv.height;
   cx.save();cx.beginPath();cx.ellipse(x,y,rx,ry,0,0,Math.PI*2);cx.clip();
   const light=cx.createRadialGradient(x+rx*.30,y-ry*.34,rx*.03,x,y,rx*1.20);
   light.addColorStop(0,'rgba(255,244,190,.21)');light.addColorStop(.38,'rgba(226,238,163,.08)');light.addColorStop(.76,'rgba(40,83,41,.025)');light.addColorStop(1,'rgba(7,30,18,.18)');
   cx.fillStyle=light;cx.fillRect(x-rx,y-ry,rx*2,ry*2);cx.restore();
  }
  const key=cx.createLinearGradient(cv.width*.78,cv.height*.03,cv.width*.24,cv.height*.72);
  key.addColorStop(0,'rgba(255,236,177,.12)');key.addColorStop(.46,'rgba(255,238,183,.025)');key.addColorStop(1,'rgba(9,30,19,.13)');
  cx.fillStyle=key;cx.fillRect(0,0,cv.width,cv.height);
  cx.restore();return cv;
 }
 const canopy=detailedTree(images.tree);
 // Vertical framing keeps the distant village, fence and meadow visible at
 // both normal and wide aspect ratios; the sky absorbs the spare space.
 function meadow(c,w,h){
  c.drawImage(images.meadow,0,0,w,h);
  const x=w*.705,y=h*.129,r=h*.031;
  const glow=c.createRadialGradient(x,y,r*.55,x,y,r*4.8);glow.addColorStop(0,'rgba(255,243,165,.85)');glow.addColorStop(.3,'rgba(255,230,134,.35)');glow.addColorStop(1,'rgba(255,233,154,0)');c.fillStyle=glow;c.fillRect(x-r*4.8,y-r*4.8,r*9.6,r*9.6);
  c.save();c.translate(x,y);c.strokeStyle='rgba(255,242,183,.46)';c.lineWidth=h*.0022;c.lineCap='round';for(let j=0;j<12;j++){const a=j*Math.PI/6+.12;c.beginPath();c.moveTo(Math.cos(a)*r*1.45,Math.sin(a)*r*1.45);c.lineTo(Math.cos(a)*r*1.95,Math.sin(a)*r*1.95);c.stroke()}c.restore();
  const disc=c.createRadialGradient(x-r*.2,y-r*.2,0,x,y,r);disc.addColorStop(0,'#fffde0');disc.addColorStop(1,'#ffe9a1');ellipse(c,x,y,r,r,disc);
 }
 function bulb(c,x,y,r){
  c.save();c.globalCompositeOperation='screen';let g=c.createRadialGradient(x,y,r,x,y,r*7);
  g.addColorStop(0,'rgba(255,211,86,.86)');g.addColorStop(.25,'rgba(255,192,58,.35)');g.addColorStop(1,'rgba(255,193,56,0)');
  c.fillStyle=g;c.fillRect(x-r*7,y-r*7,r*14,r*14);c.restore();
  ellipse(c,x,y,r*1.05,r*1.22,'#f6b646');ellipse(c,x,y-r*.14,r*.70,r*.82,'#ffeb9d');ellipse(c,x-r*.18,y-r*.37,r*.35,r*.40,'#ffffee');
 }
 function string(c,w,h,a,b,sag,bulbs=13){
  const k=h/1000; c.strokeStyle='#67513c';c.lineWidth=Math.max(1,k*1.6);c.beginPath();c.moveTo(a[0]*w,a[1]*h);c.quadraticCurveTo((a[0]+b[0])*w/2,(a[1]+b[1])*h/2+sag*h,b[0]*w,b[1]*h);c.stroke();
  for(let j=0;j<=bulbs;j++){const t=j/bulbs,x=(a[0]+(b[0]-a[0])*t)*w,y=(a[1]+(b[1]-a[1])*t+2*t*(1-t)*sag)*h;
   c.strokeStyle='#806544';c.lineWidth=Math.max(1,k);c.beginPath();c.moveTo(x,y);c.lineTo(x,y+4*k);c.stroke();bulb(c,x,y+6.5*k,3.0*k);
  }
 }
 function lantern(c,x,y,size,color){
  c.save();c.translate(x,y);c.scale(size,size);c.strokeStyle='#8b6b42';c.lineWidth=.022;c.beginPath();c.moveTo(0,-.72);c.lineTo(0,-.43);c.stroke();
  const glow=c.createRadialGradient(0,0,.2,0,0,.95);glow.addColorStop(0,'rgba(255,220,125,.35)');glow.addColorStop(1,'rgba(255,216,114,0)');c.fillStyle=glow;c.fillRect(-1,-1,2,2);
  const g=c.createRadialGradient(-.15,-.1,0,0,0,.55);g.addColorStop(0,'#fffbd2');g.addColorStop(.4,color);g.addColorStop(1,color==='#bfe8dc'?'#63bcb7':'#eba75d');ellipse(c,0,0,.34,.43,g);
  c.save();c.beginPath();c.ellipse(0,0,.34,.43,0,0,Math.PI*2);c.clip();c.strokeStyle='rgba(132,96,58,.27)';c.lineWidth=.012;
  for(let j=-3;j<=3;j++){c.beginPath();c.ellipse(0,0,Math.abs(j)*.09+.04,.43,0,0,Math.PI*2);c.stroke()}
  for(let j=-3;j<=3;j++){c.beginPath();c.ellipse(0,j*.105,.35,.045,0,0,Math.PI*2);c.stroke()}c.restore();
  c.fillStyle='#c69150';c.fillRect(-.10,-.445,.20,.035);c.fillRect(-.10,.41,.20,.035);c.strokeStyle='#d4a053';c.lineWidth=.02;c.beginPath();c.moveTo(0,.44);c.lineTo(0,.60);c.stroke();c.restore();
 }
 function pennants(c,w,h,x1,y1,x2,y2){
  c.strokeStyle='#8a7355';c.lineWidth=h*.0014;c.beginPath();c.moveTo(w*x1,h*y1);c.quadraticCurveTo(w*(x1+x2)/2,h*((y1+y2)/2+.048),w*x2,h*y2);c.stroke();
  const cols=['#e5b86b','#ef9b81','#a0cfc3','#e8c4ae','#91c4d0'];
  for(let j=1;j<10;j++){let t=j/10,x=w*(x1+(x2-x1)*t),y=h*(y1+(y2-y1)*t+2*t*(1-t)*.048),s=h*.021;
   c.fillStyle=cols[j%5];c.beginPath();c.moveTo(x-s*.58,y);c.lineTo(x+s*.58,y+s*.001);c.lineTo(x+s*.12,y+s*1.48);c.closePath();c.fill();
   c.strokeStyle='rgba(255,251,209,.55)';c.lineWidth=h*.0007;c.stroke();
  }
 }
 function trees(c,w,h){
  const tree=canopy,arr=[{x:.15,h:.68,y:.844,flip:false},{x:.50,h:.70,y:.85,flip:true},{x:.85,h:.69,y:.851,flip:false}];
  // Ground shadows are behind the model roots, on the actual meadow surface.
  for(const t of arr){
   const sx=w*t.x-h*.035,sy=h*(t.y+.008),rx=h*.13,ry=h*.025;
   c.save();c.translate(sx,sy);c.scale(rx,ry);const g=c.createRadialGradient(0,0,.05,0,0,1);g.addColorStop(0,'rgba(34,45,25,.34)');g.addColorStop(.48,'rgba(34,45,25,.20)');g.addColorStop(1,'rgba(34,45,25,0)');c.fillStyle=g;c.beginPath();c.arc(0,0,1,0,Math.PI*2);c.fill();c.restore();
   ellipse(c,w*t.x,h*(t.y+.003),h*.045,h*.009,'rgba(32,44,24,.28)');
  }
  for(const [i,t] of arr.entries()){
   const th=h*t.h,tw=th*tree.width/tree.height;c.save();c.translate(w*t.x,h*t.y);if(t.flip)c.scale(-1,1);if(i===1)c.filter='hue-rotate(-7deg) brightness(1.025)';c.drawImage(tree,-tw/2,-th,tw,th);c.restore();
  }
  // Broad warm pools make the bulbs illuminate the leaves, as in the reference.
  for(const [x,y,r] of [[.055,.31,.095],[.18,.36,.11],[.29,.48,.085],[.39,.30,.087],[.53,.38,.115],[.65,.51,.08],[.76,.34,.10],[.91,.36,.12]]){
   c.save();c.globalCompositeOperation='screen';const g=c.createRadialGradient(w*x,h*y,0,w*x,h*y,h*r);g.addColorStop(0,'rgba(255,209,91,.43)');g.addColorStop(.45,'rgba(255,221,108,.20)');g.addColorStop(1,'rgba(255,222,107,0)');c.fillStyle=g;c.fillRect(w*x-h*r,h*(y-r),h*r*2,h*r*2);c.restore();
  }
  string(c,w,h,[-.02,.34],[.34,.34],.08,15);string(c,w,h,[.34,.34],[.67,.34],.08,15);string(c,w,h,[.67,.34],[1.02,.34],.08,15);
  string(c,w,h,[.02,.57],[.34,.57],.07,15);string(c,w,h,[.34,.57],[.67,.57],.07,15);string(c,w,h,[.67,.57],[.98,.57],.07,15);
  pennants(c,w,h,.08,.39,.30,.40);pennants(c,w,h,.40,.39,.60,.39);pennants(c,w,h,.70,.39,.92,.39);
 }
 const originalStatic=Scene.prototype.paintStaticTextures;
 Scene.prototype.paintStaticTextures=function(){
  originalStatic.call(this);const d=this.dpr;
  // The square apple canvas keeps its original hit ring and animation geometry.
  texture(this,'apple',256,256,(c,w,h)=>{const im=images.apple,s=Math.min(w*.93/im.width,h*.96/im.height);c.drawImage(im,(w-im.width*s)/2,(h-im.height*s)/2,im.width*s,im.height*s)});
  texture(this,'basket',520*d,340*d,(c,w,h)=>{const im=images.basket,s=Math.min(w*.98/im.width,h*.98/im.height);c.drawImage(im,(w-im.width*s)/2,(h-im.height*s)/2,im.width*s,im.height*s)});
  texture(this,'orchard-basket-front',520*d,340*d,(c,w,h)=>{const im=images.basket,s=Math.min(w*.98/im.width,h*.98/im.height);c.save();c.beginPath();c.rect(0,h*.245,w,h);c.clip();c.drawImage(im,(w-im.width*s)/2,(h-im.height*s)/2,im.width*s,im.height*s);c.restore()});
  const player=images['player-basket'];texture(this,'orchard-player-basket',player.width*d,player.height*d,(c,w,h)=>c.drawImage(player,0,0,w,h));texture(this,'orchard-player-basket-front',player.width*d,player.height*d,(c,w,h)=>c.drawImage(images['player-basket-front'],0,0,w,h));
 };
 Scene.prototype.paintBackground=function(){
  const w=this.scale.width,h=this.scale.height;
  texture(this,'apple-sky',w,h,(c,w,h)=>meadow(c,w,h));
  texture(this,'apple-land',w,h,(c,w,h)=>trees(c,w,h));
 };
 // The original twig is a separate illustration. The supplied apple already
 // contains its stem and leaf; a transparent twig avoids drawing two stems.
 const originalSpawn=Scene.prototype.spawnApple;
 Scene.prototype.spawnApple=function(target){originalSpawn.call(this,target);this.appleView.twig.setVisible(false)};
 const originalAmbient=Scene.prototype.buildAmbient;
 Scene.prototype.buildAmbient=function(){originalAmbient.call(this);for(const cloud of this.clouds)cloud.setVisible(false)};
 const originalCreate=Scene.prototype.create;
 Scene.prototype.create=function(){originalCreate.call(this);this.orchardArtVersion='2026-12-11-exact-reference-player';this.orchardContactShadow=this.add.graphics().setDepth(29);this.basket.setVisible(false);this.playerBasket=this.add.image(0,0,'orchard-player-basket').setDepth(30).setOrigin(0,1);this.playerBasketFront=this.add.image(0,0,'orchard-player-basket-front').setDepth(32).setOrigin(0,1);this.orchardAppleShadow=this.add.graphics().setDepth(39);this.layoutPlayerBasket();this.drawOrchardShadow()};
 Scene.prototype.layoutPlayerBasket=function(){if(!this.playerBasket||!this.basket)return;const w=this.scale.width,h=this.scale.height,im=images['player-basket'],ph=Math.min(h*.45,w*.34*im.height/im.width),pw=ph*im.width/im.height,left=w*.028,bottom=h,openX=left+pw*(1090/im.width),openY=bottom-ph*(748/im.height),anchorW=pw*.42,anchorH=anchorW*(170/260);this.playerBasket.setOrigin(0,1).setDisplaySize(pw,ph).setPosition(left,bottom).setDepth(30).setVisible(true);this.playerBasketFront?.setOrigin(0,1).setDisplaySize(pw,ph).setPosition(left,bottom).setDepth(32).setVisible(true);this.playerBasketBase={x:left,y:bottom,anchorX:openX,anchorY:openY+anchorH*.25};this.basket.setDisplaySize(anchorW,anchorH).setPosition(openX,openY+anchorH*.25).setVisible(false);this.basketAnchor={x:openX,y:openY,width:pw*(547/im.width),height:ph*(123/im.height)}};
 Scene.prototype.drawOrchardShadow=function(){const s=this.orchardContactShadow,p=this.playerBasket;if(!s||!p)return;s.clear();const x=p.x+p.displayWidth*.50,y=this.scale.height*.982,rx=p.displayWidth*.40,ry=Math.max(7,this.scale.height*.018);s.fillStyle(0x263723,.22);s.fillEllipse(x,y,rx,ry);s.fillStyle(0x17251a,.10);s.fillEllipse(x,y-this.scale.height*.006,rx*.68,ry*.45)};
 Scene.prototype.drawAppleContactShadow=function(){const s=this.orchardAppleShadow,a=this.appleView?.apple;if(!s)return;s.clear();if(!a?.active||a.getData('popping'))return;const size=a.displayWidth;s.fillStyle(0x15301e,.22);s.fillEllipse(a.x-size*.09,a.y+size*.32,size*.78,size*.24)};
 const originalRelayout=Scene.prototype.relayoutStatic;
 Scene.prototype.relayoutStatic=function(){originalRelayout.call(this);this.layoutPlayerBasket();this.drawOrchardShadow()};
 Scene.prototype.pileSlot=function(index){const a=this.basketAnchor;if(!a)return originalSlot.call(this,index);const col=index%3,row=Math.floor(index/3);return[a.x+(col-1)*a.width*.225,a.y+(row-1)*a.height*.30]};
 const originalUpdate=Scene.prototype.update;
 Scene.prototype.update=function(t,d){originalUpdate.call(this,t,d);const b=this.playerBasketBase;if(b){const dy=Math.sin(t*.00115)*Math.min(1.5,this.scale.height*.0012);this.playerBasket.setPosition(b.x,b.y+dy);this.playerBasketFront.setPosition(b.x,b.y+dy);this.basket.setPosition(b.anchorX,b.anchorY+dy);this.pile.forEach((a,i)=>{const p=this.pileSlot(i);a.setPosition(p[0],p[1]+dy)})}this.drawOrchardShadow();this.drawAppleContactShadow()};
 const card=cards.find(c=>c.id==='apple');
 if(card)card.paint=function(c,w,h){meadow(c,w,h);trees(c,w,h);const im=images['player-basket'],ph=Math.min(h*.48,w*.34*im.height/im.width),pw=ph*im.width/im.height;c.drawImage(im,w*.025,h-ph,pw,ph);for(const [x,y] of [[.18,.37],[.49,.42],[.79,.34]])c.drawImage(images.apple,w*x,h*y,h*.10,h*.11)};
 const observer=new MutationObserver(()=>{
  const active=!!document.querySelector('.play-apple')||[...document.querySelectorAll('.panel h2,.result-game')].some(el=>el.textContent==='摘苹果');
  document.documentElement.classList.toggle('orchard-theme',active);
 });observer.observe(document.getElementById('root'),{subtree:true,childList:true});
 window.__orchardArt={version:'2026-12-11-exact-reference-player',assets:Object.keys(images),modelSource:'full user-provided transparent character illustration, basket-opening-aligned collection anchor, pixel-identical foreground occlusion; original gameplay rules unchanged',rulesChanged:false};
}
