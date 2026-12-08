import fs from 'node:fs/promises';
const repos=['anthropics/skills','nextlevelbuilder/ui-ux-pro-max-skill','pbakaus/impeccable','Leonxlnx/taste-skill','emilkowalski/skills','dammyjay93/interface-design','ibelick/skills','vercel-labs/agent-skills','VoltAgent/awesome-design-md','openai/skills'];
const headers={'User-Agent':'FreightOS-audit','Accept':'application/vnd.github+json'};
const out=[];
for(const repo of repos){try{const meta=await(await fetch(`https://api.github.com/repos/${repo}`,{headers})).json();const branch=meta.default_branch||'main';const tree=await(await fetch(`https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`,{headers})).json();out.push({repo,branch,sizeKb:meta.size,license:meta.license?.spdx_id||'unknown',skills:(tree.tree||[]).filter(x=>x.path.endsWith('SKILL.md')).map(x=>x.path),truncated:tree.truncated||false});}catch(e){out.push({repo,error:String(e)})}}
await fs.writeFile('.agents/source-audit.json',JSON.stringify(out,null,2));
for(const r of out)console.log(`${r.repo} ${r.license||r.error} ${r.sizeKb||''}KB ${r.skills?.length||0} skills ${r.skills?.slice(0,10).join(', ')||''}`);
