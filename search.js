'use strict';
// Local search; no network, no external dependencies.
const cleanSearch = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/ё/g,'е').trim();
const normSearch = s => cleanSearch(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const idKey = s => cleanSearch(s).replace(/[оавс]/g,c=>({о:'o',а:'a',в:'b',с:'c'}[c]));
const stopSearch = new Set('а и в во на по с со к для из от что чем как какой какая какие какого каким является это такой такое функция функции функцию пакет пакета метод'.split(' '));
const wordsSearch=s=>s?s.split(' '):[];
const searchIndexes=new WeakMap();
// Alternate spelling of code names: stringsAsFactors -> strings as factors,
// randomForest -> random forest, dplyr::group_by -> dplyr group by.
const codeWords=s=>normSearch(String(s??'').replace(/([a-z0-9])([A-Z])/g,'$1 $2'));
const codeAliases=s=>[...String(s??'').matchAll(/\b[A-Za-z][A-Za-z0-9_.]*(?:::[A-Za-z][A-Za-z0-9_.]*)?/g)].flatMap(m=>{
  const parts=m[0].split('::');
  return [...parts,m[0]].map(p=>p.toLowerCase().replace(/[_.:]+/g,''));
});
function stemSearch(w){
  if(!/^[а-я]{6,}$/.test(w))return w;
  const t=w.replace(/(иями|ями|ами|ыми|ими|ого|ему|ому|иях|ях|ах|ая|яя|ую|юю|ое|ее|ые|ие|ой|ей|ом|ем|ым|им|ых|их|ия|ию|ии|ий|ый|ов|ев|а|я|ы|и|у|ю|е|о)$/,'');
  return t.length>=4?t:w;
}
function oneEdit(a,b){
  if(a===b||Math.abs(a.length-b.length)>1)return false;
  if(a.length>b.length)[a,b]=[b,a];
  let i=0;while(i<a.length&&a[i]===b[i])i++;
  if(a.length!==b.length)return a.slice(i)===b.slice(i+1);
  return a.slice(i+1)===b.slice(i+1)||(a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
}
function nearSearch(a,b){
  if(oneEdit(a,b))return true;
  if(Math.min(a.length,b.length)<7||Math.max(a.length,b.length)>48||Math.abs(a.length-b.length)>2)return false;
  let older=null,prev=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const row=new Array(b.length+1).fill(3);row[0]=i;
    for(let j=Math.max(1,i-2);j<=Math.min(b.length,i+2);j++){
      row[j]=Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+(a[i-1]!==b[j-1]));
      if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])row[j]=Math.min(row[j],older[j-2]+1);
    }
    older=prev;prev=row;
  }
  return prev[b.length]<=2;
}
function tokenScore(t,list,fuzzy){
  if(list.includes(t))return 12;
  if(t.length>=2&&list.some(w=>w.startsWith(t)))return 8;
  if(t.length>=5&&list.some(w=>stemSearch(t)===stemSearch(w)))return 7;
  if(t.length>=3&&list.some(w=>w.includes(t)))return 5;
  if(fuzzy&&t.length>=4&&list.some(w=>nearSearch(t,w)||nearSearch(stemSearch(t),stemSearch(w))))return 1;
  return 0;
}
function searchQuestions(items,query,limit=16){
  const raw=cleanSearch(query),q=normSearch(query);
  if(!raw||raw.length>2000||limit<=0)return [];
  const qt=wordsSearch(q),significant=qt.filter(t=>!stopSearch.has(t)),required=significant.length?significant:qt,op=!q||/^%[^\s]*$/.test(raw);
  const literal=raw.replace(/^`+|`+$/g,'');
  if(op&&(!literal||/^[()[\]{};,.=_:]+$/.test(literal)&&literal!==':'&&literal!=='...'))return [];
  const codeQuery=/^[a-z][a-z0-9_.]*(?:::[a-z][a-z0-9_.]*)?(?:\(.*)?$/i.test(literal.replace(/\s+/g,''))&&literal.length>=2;
  const codeCompact=s=>cleanSearch(s).replace(/\s+/g,'');
  const emptyCall=literal.endsWith('()');
  const codeNeedle=emptyCall?literal.slice(0,-1):literal;
  const codePattern=codeQuery?new RegExp('(?:^|[^a-z0-9_.])'+codeCompact(codeNeedle).replace(/[.*+?^$${}()|[\]\\]/g,'\\$&')+(literal.endsWith(')')?'':'(?![a-z0-9_.])'),'i'):null;
  function phrase(s){return !q?0:s===q?3:q.length>=2&&s.startsWith(q)?2:q.length>=3&&s.includes(q)?1:0}
  let docs=searchIndexes.get(items);
  if(!docs){docs=items.map((item,index)=>{
    const fields=[item.question,item.answer,(item.notes||[]).map(n=>n.label+' '+n.text).join(' ')].map(s=>String(s??''));
    const ls=fields.map(normSearch);
    return {item,index,fields,ls,codes:fields.map(s=>[...s.matchAll(/`([^`]+)`/g)].map(m=>cleanSearch(m[1]))),ts:fields.map((s,i)=>[...new Set([...wordsSearch(ls[i]),...wordsSearch(codeWords(s)),...codeAliases(s)])])};
  });searchIndexes.set(items,docs)}
  function rank(d,fuzzy,partial=false){
    if(idKey(d.item.id)===idKey(raw))return 100000;
    if(/^[a-z]\d{1,3}$/.test(idKey(raw))&&idKey(d.item.id).startsWith(idKey(raw)))return 95000;
    if(op){
      // Operators and regexp fragments have no alphanumeric tokens.
      // Prefer an actual inline code snippet over punctuation in prose.
      let best=0;
      d.fields.forEach((s,i)=>{
        const codes=d.codes[i];
        const weight=3-i;
        if(codes.includes(literal))best=Math.max(best,9000+weight*100);
        else if(codes.some(c=>c.includes(literal)))best=Math.max(best,7000+weight*100);
        else if(literal.length>=2&&cleanSearch(s).includes(literal))best=Math.max(best,4000+weight*100);
      });return best;
    }
    const [Q,A]=d.ls,[TQ,TA,TN]=d.ts,qp=phrase(Q),ap=phrase(A);
    // Never silently substitute TRUE for FALSE, or omit explicit negation
    // when an approximate match drops a word.
    if(qt.some(t=>(t==='true'||t==='false')&&!TQ.includes(t)&&!TA.includes(t)))return 0;
    if(partial&&qt.includes('не')&&!TQ.includes('не')&&!TA.includes('не'))return 0;
    if(partial&&qt.includes('нет')&&!TQ.includes('нет')&&!TA.includes('нет'))return 0;
    if(qp===3)return 90000;
    if(codePattern){
      const inQ=d.codes[0].some(c=>codePattern.test(codeCompact(c)));
      const inA=d.codes[1].some(c=>codePattern.test(codeCompact(c)));
      if(inQ||inA)return inQ?87000:85000;
    }
    if(qp===2)return 80000;if(qp===1)return 70000;
    if(ap===3)return 65000;if(ap===2)return 60000;if(ap===1)return 55000;
    let score=0,errors=0,matched=0,strong=0,exactCode=false;
    for(const t of required){
      const v=[tokenScore(t,TQ,fuzzy),tokenScore(t,TA,fuzzy),tokenScore(t,TN,fuzzy)],best=Math.max(...v);
      if(!best){if(!partial||(t===required[0]&&t.length>=7))return 0;continue}
      if(best===1&&++errors>(required.length>=3?2:1))return 0;
      matched++;if(best>=7)strong++;
      if(/^[a-z][a-z0-9]{4,}$/.test(t)&&(v[0]===12||v[1]===12))exactCode=true;
      score+=Math.max(v[0]*10,v[1]*6,v[2]*3);
    }
    if(errors>=2&&strong===0)return 0;
    if(partial){
      // A pasted fragment with an extra word must still have substantive overlap.
      if(!exactCode&&(matched<2||strong<2||matched/required.length<0.6))return 0;
      if(exactCode&&matched/required.length<0.5)return 0;
      return 100+matched/required.length*100+score/required.length;
    }
    if(fuzzy&&!errors)return 0;
    return (errors?1000:10000)+score/required.length+qt.filter(t=>TQ.includes(t)).length*3;
  }
  let mode='exact',ranked=docs.map(d=>({...d,score:rank(d,false)})).filter(d=>d.score>0);
  if(!ranked.length){mode='fuzzy';ranked=docs.map(d=>({...d,score:rank(d,true)})).filter(d=>d.score>0)}
  if(!ranked.length&&!op&&required.length>=2){mode='partial';ranked=docs.map(d=>({...d,score:rank(d,true,true)})).filter(d=>d.score>0)}
  const out=ranked.sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,limit).map(d=>d.item);
  Object.defineProperty(out,'matchMode',{value:mode});
  return out;
}
if(typeof module!=='undefined'&&module.exports)module.exports=searchQuestions;

