/* Barème public uniquement. Aucun calcul de rémunération du mandataire. */
'use strict';
// Modifier ici le barème après validation du document officiel de l'agence.
const BAREME = Object.freeze([
  {from:0,to:80000,rate:10,minimum:4000},
  {from:80000,to:100000,rate:9,minimum:5000},
  {from:100000,to:200000,rate:8,minimum:0},
  {from:200000,to:250000,rate:7.5,minimum:0},
  {from:250000,to:300000,rate:7,minimum:0},
  {from:300000,to:350000,rate:6.5,minimum:0},
  {from:350000,to:400000,rate:6,minimum:0},
  {from:400000,to:500000,rate:5.5,minimum:0},
  {from:500000,to:Infinity,rate:5,minimum:0}
]);
// En vente classique uniquement : 'affiche' (prix saisi FAI) ou 'net-vendeur'
// (prix saisi hors honoraires, le prix affiché est alors calculé). En succession,
// le prix saisi est hors honoraires ; en VEFA, il s'agit du prix TTC promoteur.
const BASE_CLASSIQUE = 'affiche';
const TVA = 0.20;
const VEFA_RATE = 5;
const VEFA_ARRONDI_CENTAINE = true;
const euro = new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0});
const number = new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2});
const pct = n=>number.format(n)+' %';
function parsePrice(s){
  const v=String(s).trim().replace(/[\s  €]/g,'').replace(',','.');
  if(!/^\d+(?:\.\d{0,2})?$/.test(v))return null;
  const [whole,frac='']=v.split('.'); const cents=Number(whole)*100+Number(frac.padEnd(2,'0'));
  return Number.isSafeInteger(cents)&&cents>0&&cents<=100000000000?cents:null;
}
function bandLabel(b){return Number.isFinite(b.to)?`De ${number.format(b.from)} à ${number.format(b.to-1)} €`:`${number.format(b.from)} € et plus`;}
// Honoraires « ajoutés » au prix (payés par l'acquéreur en plus) : succession, ou vente classique sur base net vendeur.
const isAdded=(type,base=BASE_CLASSIQUE)=>type==='succession'||(type==='classic'&&base==='net-vendeur');
function calculate(priceCents,type='classic',base=BASE_CLASSIQUE){
  if(!Number.isSafeInteger(priceCents)||priceCents<=0||priceCents>100000000000)throw new RangeError('Prix invalide');
  if(!['classic','succession','vefa'].includes(type)||!['affiche','net-vendeur'].includes(base))throw new RangeError('Type ou base invalide');
  const price=priceCents/100; const vefa=type==='vefa';
  const band=BAREME.find(b=>price>=b.from&&price<b.to);
  const rate=vefa?VEFA_RATE:band.rate; const minimum=vefa?0:band.minimum;
  // Arithmétique entière : évite un arrondi inférieur erroné près des multiples de 100.
  const raw=BigInt(priceCents)*BigInt(Math.round(rate*100))/10000n;
  const ttc=Math.max(minimum,vefa&&!VEFA_ARRONDI_CENTAINE?Number(raw)/100:Number(raw/10000n)*100);
  const ht=ttc/(1+TVA), vat=ttc-ht;
  const added=isAdded(type,base);
  const total=added?price+ttc:price; const net=added?price:price-ttc;
  const invalid=net<=0;
  const next=vefa?null:BAREME.find(b=>b.from>price);
  const near=next && price>=next.from*.97 ? next : null;
  return {price,type,base,band,rate,minimum,ttc,ht,vat,total,net,invalid,near,relative:type==='succession'?ttc/price*100:null};
}
/* Calcul inverse.
   - mode 'net'   : on connaît le montant perçu par le vendeur → on cherche le prix de vente (honoraires inclus).
   - mode 'total' : on connaît le prix payé par l'acquéreur (honoraires en plus) → on cherche le prix hors honoraires.
   Les honoraires étant des multiples de 100 € (ou un minimum), on teste les montants d'honoraires possibles
   autour de l'estimation, pour chaque tranche, et on garde ceux qui retombent exactement sur la cible. */
function solve(targetEuros,type,mode,base=BASE_CLASSIQUE){
  const target=Math.round(targetEuros);
  if(!(target>0))return null;
  const bands=type==='vefa'?[{rate:VEFA_RATE,minimum:0}]:BAREME;
  const found=[];
  for(const b of bands){
    const r=b.rate/100;
    const est=mode==='net'?target*r/(1-r):target*r/(1+r);
    const k0=Math.floor(est/100);
    const fees=[b.minimum];for(let k=k0-3;k<=k0+3;k++)if(k>=0)fees.push(k*100);
    for(const fee of fees){
      const x=mode==='net'?target+fee:target-fee;
      if(x<=0||x>1e9)continue;
      const c=calculate(Math.round(x*100),type,base);
      if(!c.invalid&&(mode==='net'?c.net===target:c.total===target))found.push(c);
    }
  }
  if(found.length){
    // Vendeur : le prix le plus bas pour le même net. Acquéreur : le net le plus élevé pour le même total.
    found.sort((a,b)=>mode==='net'?a.total-b.total:b.net-a.net);
    return {c:found[0],exact:true};
  }
  // Montant non atteignable exactement (saut de tranche) : on retient le plus proche au-dessus.
  if(mode==='net'){
    const cands=bands.filter(b=>b.from>0).map(b=>calculate(b.from*100,type,base)).filter(c=>c.net>=target).sort((a,b)=>a.total-b.total);
    return cands.length?{c:cands[0],exact:false}:null;
  }
  // Mode 'total' : on retient le prix le plus proche en dessous du montant visé.
  const below=[];
  for(const b of bands){
    const r=b.rate/100, k0=Math.floor(target*r/(1+r)/100);
    const fees=[b.minimum];for(let k=k0-3;k<=k0+3;k++)if(k>=0)fees.push(k*100);
    for(const fee of fees){const x=target-fee;if(x<=0)continue;const c=calculate(Math.round(x*100),type,base);if(!c.invalid&&c.total<=target)below.push(c);}
  }
  below.sort((a,b)=>b.total-a.total||b.net-a.net);
  return below.length?{c:below[0],exact:false}:null;
}
if(typeof module!=='undefined'&&module.exports)module.exports={BAREME,BASE_CLASSIQUE,parsePrice,calculate,solve};
if(typeof document!=='undefined'){
  const $=id=>document.getElementById(id);
  $('bareme-rows').innerHTML=BAREME.map((b,i)=>`<tr data-band="${i}"><td>${bandLabel(b)}</td><td>${pct(b.rate)}</td><td>${b.minimum?euro.format(b.minimum):'—'}</td></tr>`).join('');
  const money=n=>euro.format(n);
  const fmt=n=>number.format(Math.round(n));
  let source='price'; // dernier champ saisi : 'price' (prix de vente) ou 'net' (montant perçu)
  function labels(type){
    const vefa=type==='vefa', added=isAdded(type);
    $('price-label').textContent=vefa?'Prix de vente TTC du programme (€)':'Prix de vente du bien (€)';
    $('price-help').textContent=vefa?'Honoraires payés par le promoteur, inclus dans le prix du programme.':added?'Prix payé par l’acquéreur, honoraires inclus.':'Prix affiché, honoraires inclus.';
    $('net-label').textContent=vefa?'Montant perçu par le promoteur (€)':'Montant que vous souhaitez percevoir (€)';
    $('net-help').textContent=vefa?'Solde après honoraires. Le prix du programme s’ajuste.':added?'Prix hors honoraires : les honoraires sont payés en plus par l’acquéreur. Le prix de vente s’ajuste.':'Une fois les honoraires payés. Le prix de vente s’ajuste.';
  }
  function compute(type){
    const field=source==='price'?$('price'):$('net');
    const cents=parsePrice(field.value);
    if(cents===null)return {error:'Saisissez un montant positif (jusqu’à 1 milliard d’euros).'};
    const added=isAdded(type);
    // Saisie directe : prix de vente (classique, VEFA) ou montant perçu (succession).
    if((source==='price'&&!added)||(source==='net'&&added)){
      const c=calculate(cents,type);
      return c.invalid?{error:'Le minimum d’honoraires dépasse le prix saisi. Ce prix ne permet pas une simulation cohérente.'}:{c,exact:true};
    }
    const s=solve(cents/100,type,added?'total':'net');
    return s||{error:'Ce montant ne permet pas une simulation cohérente.'};
  }
  function render(){
    const type=$('type').value; labels(type);
    const r=compute(type), c=r.c, error=r.error||'';
    const other=source==='price'?$('net'):$('price');
    if(c)other.value=fmt(source==='price'?c.net:c.total);
    $('error').textContent=error;$('error').hidden=!error;
    $('price').setAttribute('aria-invalid',String(!!error&&source==='price'));$('net').setAttribute('aria-invalid',String(!!error&&source==='net'));
    $('result').hidden=!!error;$('threshold').hidden=true;
    $('approx').hidden=!c||r.exact;
    if(c&&!r.exact)$('approx').textContent=`Ce montant exact n’est pas atteignable avec le barème : le plus proche est un prix de ${money(c.total)}, pour ${money(c.net)} perçus.`;
    document.querySelectorAll('[data-band]').forEach((el,i)=>el.classList.toggle('active',!!c&&!error&&type!=='vefa'&&BAREME[i]===c.band));
    if(error)return;
    $('band').textContent=type==='vefa'?`VEFA · ${pct(c.rate)} TTC`:`${bandLabel(c.band)} · ${pct(c.rate)}${c.minimum&&c.ttc===c.minimum?' · minimum appliqué':''}`;
    $('ttc').textContent=money(c.ttc);$('ht').textContent=money(c.ht);$('tva').textContent=money(c.vat);
    const rows=type==='succession'?[['Prix hors honoraires',money(c.price)],['Total acquéreur (hors frais de notaire)',money(c.total)],['Honoraires / prix hors honoraires',pct(c.relative)]]:type==='vefa'?[['Prix TTC payé par l’acquéreur',money(c.total)],['Solde promoteur après honoraires',money(c.net)]]:[['Prix affiché, honoraires inclus',money(c.total)],['Net vendeur estimé',money(c.net)]];
    $('result-dl').replaceChildren(...rows.map(([label,value])=>{const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;div.append(dt,dd);return div;}));
    [['bar-net',c.net],['bar-ht',c.ht],['bar-tva',c.vat]].forEach(([id,n])=>$(id).style.width=(n/c.total*100)+'%');
    $('net-legend').textContent=type==='vefa'?'Solde promoteur':type==='succession'?'Prix hors honoraires':'Net vendeur';
    const fee=`Les honoraires sont de ${money(c.ttc)} TTC, soit ${money(c.ht)} HT et ${money(c.vat)} de TVA reversée à l’État.`;
    $('explanation').textContent=type==='succession'?`Pour un prix hors honoraires de ${money(c.price)}, ${fee.charAt(0).toLowerCase()+fee.slice(1)} L’acquéreur paie ${money(c.total)} hors frais de notaire.`:type==='vefa'?`Pour un programme à ${money(c.price)} TTC, les honoraires sont à la charge du promoteur. ${fee} L’acquéreur ne paie pas ces honoraires en supplément.`:`Pour un bien vendu ${money(c.total)}, ${fee.charAt(0).toLowerCase()+fee.slice(1)} Le vendeur perçoit ${money(c.net)}.`;
    // Rappel de la base de calcul du taux (évite la confusion « 10 % du net vendeur »).
    const bn=$('base-note');if(bn)bn.textContent=type==='vefa'?'Le taux s’applique au prix TTC du programme.':isAdded(type)?'Le taux s’applique au prix hors honoraires.':'Le taux s’applique au prix de vente, honoraires inclus.';
    if(c.near){const n=calculate(c.near.from*100,type);$('threshold').textContent=`Effet de seuil : à ${money(c.near.from)}, le taux passe à ${pct(n.rate)} et les honoraires estimés à ${money(n.ttc)}, contre ${money(c.ttc)} pour votre prix. Les tranches ne sont pas cumulatives.`;$('threshold').hidden=false;}
  }
  const tidy=el=>{const c=parsePrice(el.value);if(c!==null)el.value=number.format(c/100);};
  ['price','net'].forEach(id=>{
    $(id).addEventListener('input',()=>{source=id;render();});
    $(id).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();source=id;tidy($(id));render();}});
    $(id).addEventListener('blur',()=>tidy($(id)));
  });
  $('type').addEventListener('change',render);
  // Croix de fermeture du barème officiel
  document.querySelectorAll('.close-doc').forEach(btn=>btn.addEventListener('click',()=>{const d=btn.closest('details');d.open=false;d.querySelector('summary').focus();}));
  render();
}
