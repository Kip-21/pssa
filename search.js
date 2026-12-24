'use strict';
// Local search; no network, no external dependencies.
const cleanSearch = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/ё/g,'е').trim();
const normSearch = s => cleanSearch(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const idKey = s => cleanSearch(s).replace(/[оавс]/g,c=>({о:'o',а:'a',в:'b',с:'c'}[c]));
const stopSearch = new Set('а и в во на по с со к для из от что чем как какой какая какие какого каким является это такой такое функция функции функцию пакет пакета метод'.split(' '));
const wordsSearch=s=>s?s.split(' '):[];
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
function tokenScore(t,list,fuzzy){
  if(list.includes(t))return 12;
  if(t.length>=2&&list.some(w=>w.startsWith(t)))return 8;
  if(t.length>=5&&list.some(w=>stemSearch(t)===stemSearch(w)))return 7;
  if(t.length>=4&&list.some(w=>w.includes(t)))return 5;
  if(fuzzy&&t.length>=5&&list.some(w=>oneEdit(t,w)||oneEdit(stemSearch(t),stemSearch(w))))return 1;
  return 0;
}
function searchQuestions(items,query,limit=16){
  const raw=cleanSearch(query),q=normSearch(query);
  if(!raw||limit<=0||(!q&&!/^%[^%\s]+%$/.test(raw)))return [];
  const qt=wordsSearch(q),significant=qt.filter(t=>!stopSearch.has(t)),required=significant.length?significant:qt,op=/^%[^%\s]+%$/.test(raw);
  function phrase(s){return !q?0:s===q?3:q.length>=2&&s.startsWith(q)?2:q.length>=3&&s.includes(q)?1:0}
  const docs=items.map((item,index)=>{
    const fields=[item.question,item.answer,(item.notes||[]).map(n=>n.label+' '+n.text).join(' '),item.source].map(s=>String(s??''));
    const ls=fields.map(normSearch);
    return {item,index,fields,ls,ts:ls.map(wordsSearch)};
  });
  function rank(d,fuzzy){
    if(idKey(d.item.id)===idKey(raw))return 100000;
    if(/^[a-z]\d{1,3}$/.test(idKey(raw))&&idKey(d.item.id).startsWith(idKey(raw)))return 95000;
    if(op){const pos=d.fields.findIndex(s=>cleanSearch(s).includes(raw));return pos<0?0:9000-pos*1000}
    const [Q,A]=d.ls,[TQ,TA,TN,TS]=d.ts,qp=phrase(Q),ap=phrase(A);
    if(qp===3)return 90000;if(qp===2)return 80000;if(qp===1)return 70000;
    if(ap===3)return 65000;if(ap===2)return 60000;if(ap===1)return 55000;
    let score=0,errors=0;
    for(const t of required){
      const v=[tokenScore(t,TQ,fuzzy),tokenScore(t,TA,fuzzy),tokenScore(t,TN,fuzzy),tokenScore(t,TS,fuzzy)],best=Math.max(...v);
      if(!best||(best===1&&++errors>1))return 0;
      score+=Math.max(v[0]*10,v[1]*6,v[2]*3,v[3]);
    }
    if(fuzzy&&!errors)return 0;
    return (errors?1000:10000)+score/required.length+qt.filter(t=>TQ.includes(t)).length*3;
  }
  let ranked=docs.map(d=>({...d,score:rank(d,false)})).filter(d=>d.score>0);
  if(!ranked.length)ranked=docs.map(d=>({...d,score:rank(d,true)})).filter(d=>d.score>0);
  return ranked.sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,limit).map(d=>d.item);
}
if(typeof module!=='undefined'&&module.exports)module.exports=searchQuestions;
