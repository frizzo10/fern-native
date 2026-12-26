import React from 'react';
import { render, act, fireEvent, cleanup } from '@testing-library/react-native';
import { Alert, Share, Linking, Text } from 'react-native';
const {S,seed,full}=require('./seed.js');const fs=require('fs');
const from=+(process.env.FROM||1),to=+(process.env.TO||6),STEPS=+(process.env.STEPS||150);
const report=[];const seen=new Set();
const rec=(seedN,kind,msg,trail)=>{const k=(kind+msg).replace(/\d+/g,'#').slice(0,150);if(seen.has(k))return;seen.add(k);report.push({seedN,kind,msg:msg.slice(0,700),trail:trail.slice(-6)});fs.writeFileSync(`/tmp/bug/monkey_${from}.json`,JSON.stringify(report,null,1))};
const recipe={title:'Lemon Rice',emoji:'🍚',time:'20 min',difficulty:'Easy',cuisine:'Greek',mealType:'Dinner',description:'x',servings:4,ingredients:['1 cup rice','1 lemon'],instructions:['Boil','Eat']};
for(let n=from;n<=to;n++)test('monkey '+n,async()=>{
 let x=n*7919;const rnd=()=>(x=(x*1103515245+12345)%2147483648)/2147483648;const pick=a=>a[Math.floor(rnd()*a.length)];
 seed(n%4!==0);if(process.env.LOC?process.env.LOC==='es':n%3===0)S.fern_user_locale='es';S.fern_location_setup_last='x';S.fern_location_setup_count='3';if(n%2)['home','find','recipes','shopping','more','family'].forEach(k=>{S['fern_tour_seen_'+k]='true'});
 const trail=[];const h=n%5;
 global.fetch=jest.fn(async(u,o={})=>{u=String(u);const bad=rnd();if(h===1&&bad<.25)throw new TypeError('Network request failed');if(h===2&&bad<.3)return{ok:false,status:500,headers:{get:()=>null},json:async()=>({error:'boom'}),text:async()=>'<html>502</html>'};
  let b={};try{b=JSON.parse(o.body||'{}')}catch(e){}
  let r={};if(/\/sync/.test(u))r=b.action==='pull'?{success:true,data:n%4===0?{}:{saved:full.rv4_saved,books:full.rv4_books,meal_plan:full.rv4_meal_plan,shopping:full.rv4_master_shop,activities:full.rv4_activities,user_stores:full.cpc_user_stores,remi_explicit:full.remi_explicit,coupons:full.rv4_wallet_coupons,followed_bloggers:[],tier:'free'}}:{success:true};
  else if(/\/ai$/.test(u)){const t=pick([JSON.stringify([recipe,recipe]),JSON.stringify({recipes:[recipe]}),JSON.stringify({reply:'Hi',options:[recipe],actions:[]}),'sorry no','{"reply":"cut',JSON.stringify({...recipe,ingredients:null})]);r={content:[{type:'text',text:t}]}}
  else if(/store-deals/.test(u))r={stores:[{storeKey:'publix',store:'Publix',requested:'Publix',itemCount:9,items:[{name:'Beef',price:'$3',category:'meat',cookable:true}]}]};
  else if(/fetch-coupons/.test(u))r={coupons:[{id:'1',title:'$2 off milk',store:'',expiry:'2030-01-01',discount:'$2',redemption:'digital'},{id:'2',title:null,store:null}]};
  else if(/auth/.test(u))r={success:true,token:'tok',refreshToken:'r2',user:{id:'u1',email:'a@b.c'}};
  return{ok:true,status:200,headers:{get:()=>'application/json'},json:async()=>r,text:async()=>JSON.stringify(r),arrayBuffer:async()=>new ArrayBuffer(8)}});
 const ce=console.error;console.log=console.warn=()=>{};
 console.error=(...a)=>{const m=a.map(String).join(' ');if(/error occurred|Text strings must be|Rendered (more|fewer)|change in the order|Maximum update|Objects are not valid/.test(m))rec(n,'console',m,trail)};
 const alerts=[];Alert.alert=(t,m,bt)=>{if(process.env.DUMP)fs.appendFileSync(`/tmp/bug/texts_${from}.txt`,`ALERT ${t} // ${m||''} // ${(bt||[]).map(b=>b.text).join('|')}\n`);if(/undefined|\{[a-z]+\}|\[object/.test(String(t)+' '+String(m||'')))rec(n,'alert text',t+' '+m,trail);alerts.push(bt||[])};Alert.prompt=(t,m,bt)=>{alerts.push((Array.isArray(bt)?bt:[]).map(b=>({...b,onPress:()=>b.onPress&&b.onPress('28557')})))};
 Share.share=async()=>({action:'sharedAction'});Linking.openURL=async()=>true;Linking.openSettings=async()=>{};
 const onRej=e=>rec(n,'unhandled',String(e&&e.stack||e),trail);process.on('unhandledRejection',onRej);
 const App=require('../App').default;let r;
 const tick=(ms)=>act(async()=>{await new Promise(z=>setTimeout(z,ms))});
 r=await render(<App/>);await tick(1500);
 for(let i=0;i<STEPS;i++){
  if(alerts.length){const bt=alerts.shift();const c=bt.length?pick(bt):null;if(c&&c.onPress&&!/delete my account|sign out|log ?out|cerrar sesi/i.test(c.text||'')){trail.push('ALERT:'+c.text);try{await act(async()=>{const q=c.onPress();if(q&&q.catch)q.catch(e=>rec(n,'press rejected',String(e&&e.stack),trail.slice()))})}catch(e){rec(n,'press threw',String(e.stack),trail)}}}
  let nodes=[];try{nodes=r.UNSAFE_root.findAll(z=>typeof z.type!=='string'&&z.props&&!z.props.disabled&&(typeof z.props.onPress==='function'||(typeof z.props.onChangeText==='function'))&&/Touchable|Pressable|TextInput|TabBar|Switch/.test(z.type.displayName||z.type.name||z.type.render?.displayName||z.type.render?.name||''))}catch(e){}
  if(!nodes.length){await tick(100);continue}
  const nd=pick(nodes);let lab=nd.props.testID||nd.props.accessibilityLabel||nd.props.placeholder||'';if(!lab){try{lab=nd.findAllByType(Text).map(t=>[].concat(t.props.children).filter(c=>typeof c==='string').join('')).join('|').slice(0,50)}catch(e){}}
  if(/sign out|log ?out|delete my|cerrar ses|eliminar mi/i.test(lab))continue;if(process.env.LOC&&/english|ingl[eé]s|^en$|🇺🇸|espa[nñ]ol/i.test(lab))continue;
  trail.push(lab||'?');
  try{await act(async()=>{if(nd.props.onChangeText)nd.props.onChangeText(pick(['milk','','🍕','28607','a'.repeat(200)]));else{const q=nd.props.onPress({nativeEvent:{},preventDefault(){},stopPropagation(){}});if(q&&q.catch){const tr=trail.slice();q.catch(e=>rec(n,'press rejected',String(e&&e.stack),tr))}}})}catch(e){rec(n,'press threw',String(e.stack),trail)}
  await tick(i%10===9?700:15);
  try{const j=JSON.stringify(r.toJSON());const T=[];(function w(z,p){if(!z)return;if(Array.isArray(z))return z.forEach(q=>w(q,p));if(typeof z==="string"){T.push(z);if(!/Text/.test(p)&&z.trim())rec(n,"bare text",p+": "+z,trail);return}w(z.children,z.type)})(JSON.parse(j),"");if(process.env.DUMP){const F=`/tmp/bug/texts_${from}.txt`;global.__tx=global.__tx||new Set();T.forEach(z=>{if(/[a-z]{3}/i.test(z)&&!global.__tx.has(z)){global.__tx.add(z);fs.appendFileSync(F,z.replace(/\n/g,' ')+'\n')}})}const m=T.find(z=>/undefined|\[object|NaN/.test(z));if(m)rec(n,"text",m,trail);const mk=T.find(z=>/^[a-z]+(_[a-z0-9]+)+$/.test(z));if(mk)rec(n,"raw key",mk,trail);if(/Try again/.test(j)&&/fern_last_crash|hit a problem/i.test(j))rec(n,'boundary',j.slice(0,300),trail)}catch(e){}
 }
 report.steps=(report.steps||0)+trail.length;process.off('unhandledRejection',onRej);console.error=ce;console.info('seed',n,'taps',trail.length,'uniq',new Set(trail).size);
 try{await cleanup()}catch(e){}
},280000);
