import {readFileSync} from 'fs';
const root=process.cwd();
const {readCatalog}=await import('file://'+encodeURI(root)+'/dev/catalog.mjs');const {Catalog}=await import('file://'+encodeURI(root)+'/app/js/catalog.js');
const c=new Catalog(readCatalog());const P=JSON.parse(readFileSync(process.argv[2]));
let same=0;const bad=new Map(),cl=new Map(),mom=new Map(),kinds=new Map();
for(const [n,t] of P){for(const [d,bs] of Object.entries(t.footswitch||{}))for(const [b,f] of Object.entries(bs)){const id=t[d]?.[b]?.['@model'];let m;try{m=c.get(id)}catch{};if(!m)continue;
 if(m.name===f['@fs_label'])same++;else bad.set(m.name+' => '+f['@fs_label'],(bad.get(m.name+' => '+f['@fs_label'])||0)+1);
 const k=m.kind+' '+(f['@fs_ledcolor']??0).toString(16)+' '+f['@fs_enabled'];kinds.set(k,(kinds.get(k)||0)+1)}
 for(const [k,v] of Object.entries(t))if(/^commandFS/.test(k))cl.set(v['@fs_customlabel']+'|'+v['@fs_label'],(cl.get(v['@fs_customlabel']+'|'+v['@fs_label'])||0)+1)}
console.log(same,[...bad].sort((a,b)=>b[1]-a[1]).slice(0,25));console.log([...cl].slice(0,6));console.log([...kinds].sort().map(x=>x.join(':')).join('\n'));
