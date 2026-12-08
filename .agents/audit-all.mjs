import fs from 'node:fs/promises';
const brief=await fs.readFile('C:/Users/Administrator/.codex/attachments/6c6ab3f8-f9c6-4935-925d-16b1d662af2b/Yapıştırılan metin.txt','utf8');
const repos=[...new Set([...brief.matchAll(/https:\/\/github\.com\/([^\s)]+)/g)].map(x=>x[1]))];
const headers={'User-Agent':'FreightOS-audit','Accept':'application/vnd.github+json'};
const result=[];
for(let i=0;i<repos.length;i+=6){const batch=await Promise.all(repos.slice(i,i+6).map(async repo=>{try{const res=await fetch(`https://api.github.com/repos/${repo}`,{headers});const data=await res.json();return {repo,ok:res.ok,branch:data.default_branch,sizeKb:data.size,license:data.license?.spdx_id||'unknown',archived:data.archived||false,description:data.description||'',error:res.ok?undefined:data.message}}catch(e){return {repo,ok:false,error:String(e)}}}));result.push(...batch)}
await fs.writeFile('.agents/all-source-audit.json',JSON.stringify(result,null,2));
for(const r of result)console.log(`${r.ok?'OK':'ERROR'} ${r.repo} ${r.license||''} ${r.sizeKb||''}KB ${r.error||''}`);
