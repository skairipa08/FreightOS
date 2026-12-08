import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
const sources=JSON.parse(await fs.readFile('.agents/all-source-audit.json','utf8'));
await fs.mkdir('.agents/sources',{recursive:true});
const queue=sources.map(x=>x.repo).filter(x=>x!=='Leonxlnx/taste-skill');
const results=[];
async function clone(repo){const dest='.agents/sources/'+repo.replace('/','--');try{await fs.access(dest);return {repo,status:'exists',dest}}catch{}return await new Promise(resolve=>{const child=spawn('git',['clone','--depth','1','--filter=blob:none','--sparse','--quiet',`https://github.com/${repo}.git`,dest],{windowsHide:true});let error='';child.stderr.on('data',x=>error+=x.toString());const timer=setTimeout(()=>child.kill(),120000);child.on('close',code=>{clearTimeout(timer);resolve({repo,status:code===0?'cloned':'failed',dest,error:error.slice(-250)})})})}
async function worker(){while(queue.length){const repo=queue.shift();if(!repo)break;const r=await clone(repo);results.push(r);console.log(`${r.status} ${repo} ${r.error||''}`)}}
await Promise.all(Array.from({length:4},worker));
await fs.writeFile('.agents/source-fetch-result.json',JSON.stringify(results,null,2));
