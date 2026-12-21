import kb from './knowledge.v1.json' with {type:'json'};
const publicEntry=({id,question,answer,sources})=>({id,question,answer,sources});
export const publicKB={version:kb.version,entries:kb.entries.map(publicEntry)};
const fallback={title:'Veyra AI project documentation',url:'https://github.com/lowtidecoder/Veyra-AI'};
const cap=350;
export const statusError=(status,message)=>Object.assign(new Error(message),{status});
const stop=new Set(['the','a','an','in','to','on','of','and','for','can','how','do','i','my','is','with','and','please','veyra','ai']);
const words=s=>s.normalize('NFKC').toLowerCase().replace(/[’']/g,'').match(/[a-z0-9]+/g)||[];
export function lookup(question) {
  const q=words(question), phrase=' '+q.join(' ')+' ', query=new Set(q.filter(t=>!stop.has(t)));
  const ranked=kb.entries.map(entry=>{
    const best=Math.max(0,...entry.terms.map(term=>phrase.includes(' '+term+' ')?(term.includes(' ')?5:2):0));
    const known=new Set(words(entry.terms.join(' ')+' '+entry.question).filter(t=>!stop.has(t)));
    const hits=[...query].filter(t=>known.has(t)).length;
    return {entry,best,score:best+hits};
  }).filter(row=>row.best>=5||row.score>=3).sort((a,b)=>b.score-a.score||a.entry.id.localeCompare(b.entry.id));
  if (!ranked.length||ranked[0].score===ranked[1]?.score) {
    return {version:kb.version,matched:false,answer:'No matching entry in the public support guide. Check the project documentation or ask a short, general product question.',sources:[fallback]};
  }
  return {version:kb.version,matched:true,...publicEntry(ranked[0].entry)};
}

export function validate(payload) {
  if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).length!==1||typeof payload.question!=='string')throw statusError(400,'Send a JSON object containing only question.');
  const s=payload.question.normalize('NFKC').trim();
  if(s.length<4||s.length>cap||/[\r\n\u0000-\u001f\u007f]/u.test(payload.question))throw statusError(400,'Ask one plain-text support question of 4–350 characters on one line.');
  // Screening is conservative, not a redaction guarantee. Clients must not send private content.
  if(/\d{17,20}|<[@#][!&]?\d+>|(?:discord(?:app)?\.com|discord\.gg)\s*\/|\b(?:transcript|conversation history|chat history|ticket history)\b|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b(?:sk|rk|ghp|gho)[-_][A-Z0-9_-]{12,}/iu.test(s))
    throw statusError(400,'Send a public product question without Discord IDs, links, transcripts, contact details or credentials.');
  return s;
}
