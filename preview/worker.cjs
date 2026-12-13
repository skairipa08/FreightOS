const fs = require('node:fs')
const {join} = require('node:path')
const {spawn, spawnSync} = require('node:child_process')
const {randomBytes, randomUUID, createHash} = require('node:crypto')
const {setTimeout: wait} = require('node:timers/promises')
const root = process.cwd()
const repo = 'https://github.com/skairipa08/FreightOS.git'
const host = '127.0.0.1'
const log = require.main===module ? fs.openSync('preview.log','a') : 2
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(path|pathext|appdata|localappdata|userprofile|username|systemroot|systemdrive|windir|comspec|programfiles.*|temp|tmp|homedrive|homepath|number_of_processors|processor_architecture|node_use_system_ca|git_terminal_prompt|gcm_interactive)$/i.test(key)))
Object.assign(env,{NEXT_TELEMETRY_DISABLED:'1',TURBO_TELEMETRY_DISABLED:'1',CI:'true'})
const read = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : null
function save(file,value){
  fs.writeFileSync(file+'.new', JSON.stringify(value))
  fs.renameSync(file+'.new',file)
}
function slot(file){
  const s=read(file)
  if(s && (!/^[a-f0-9]{8}-[a-f0-9]{3}$/.test(require('node:path').basename(s.dir)) ||
      require('node:path').dirname(s.dir)!==join(root,'releases') || s.data!==s.dir+'-db' ||
      !/^[0-9a-f]{40}$/.test(s.sha))) throw Error('Sürüm kaydı doğrulanamadı. Dosyalar korunuyor.')
  return s
}
const active = require.main===module && slot('active.json')
let remote='—', phase='', warning=''
function status(message,s=active,services='Denetleniyor'){
  phase=message
  const info = [message, 'Sprint '+(s?.version || '—')+'    ·    Yerel '+(s?.sha.slice(0,10)||'—')+'    ·    GitHub '+remote.slice(0,10),
    'Son güncelleme  '+(s?.date||'—'), services,warning].join('\r\n')
  fs.writeFileSync('status.txt',info)
  fs.writeSync(log,new Date().toISOString()+' '+message+'\n')
}
function run(cmd,args,cwd=root,extra={},capture=false,allowed=[0],timeout=900000){
  const p=spawnSync(cmd,args,{cwd,env:{...env,...extra},windowsHide:true,timeout,
    stdio:['ignore',capture?'pipe':log,log],encoding:'utf8',maxBuffer:8e6})
  if(!allowed.includes(p.status)) throw Error(phase+' başarısız ('+cmd.split('\\').pop()+'). preview.log dosyasını inceleyin.')
  return capture?p.stdout.trim():p.status
}
const git=(dir,...args)=>run('git.exe',args,dir,{},true,[0],300000)
const node=(dir,args,extra,capture)=>run(process.execPath,args,dir,extra,capture)
const pg=(s,...args)=>run(join(root,'pg/bin/pg_ctl.exe'),['-D',s.data,...args],root,{},false,args[0]==='status'?[0,3]:[0])
async function free(port){
  await new Promise((resolve,reject)=>{
    const server=require('node:net').createServer()
    server.once('error',()=>reject(Error(port+' numaralı bağlantı noktası dolu. Diğer uygulamayı kapatın.')))
    server.listen(port,host,()=>server.close(resolve))
  })
}
async function startDb(s){
  if(pg(s,'status')===3){
    await free(55474)
    pg(s,'-l',join(s.dir,'postgres.log'),'-o','-h 127.0.0.1 -p 55474','-w','start')
  }
  const pid=fs.readFileSync(join(s.data,'postmaster.pid'),'utf8').split(/\r?\n/)
  if(pid[3]!=='55474'||pid[5]!==host) throw Error('PostgreSQL adresi doğrulanamadı.')
}
function stopDb(s){
  if(s && fs.existsSync(join(s.data,'PG_VERSION')) && pg(s,'status')===0) pg(s,'-m','fast','-w','stop')
}
function owned(name){
  const r=read(name+'.json')
  if(!r || !Number.isInteger(r.pid) || r.pid<=0 || !/^freight-[a-f0-9-]{36}$/.test(r.token)) return false
  return run('powershell.exe',['-NoProfile','-Command',`
    $p=Get-CimInstance Win32_Process -Filter 'ProcessId=${r.pid}'
    if($p.Name -ne 'node.exe' -or !$p.CommandLine.Contains('${r.token}')){exit 1}
  `],root,{},false,[0,1])===0
}
function stopApps(){
  for(const name of ['web','api']){
    const record=read(name+'.json')
    if(!record) continue
    const {pid,token}=record
    if(!Number.isInteger(pid)||pid<=0||!/^freight-[a-f0-9-]{36}$/.test(token)) throw Error('Süreç kimliği geçersiz.')
    run('powershell.exe',['-NoProfile','-Command',`
      $ErrorActionPreference='Stop'
      $p=Get-Process -Id ${pid} -ErrorAction SilentlyContinue
      if($p -and $p.ProcessName -eq 'node'){
        $null=$p.Handle
        $w=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'
        if($w.CommandLine.Contains('${token}')){ $p.Kill(); $p.WaitForExit() }
      }`])
    fs.unlinkSync(name+'.json')
  }
}
function config(s){
  const e=require('node:util').parseEnv(fs.readFileSync('.env','utf8'))
  if(!/^postgresql:\/\/freightos:[a-f0-9]{64}@127\.0\.0\.1:55474\/freightos$/.test(e.DATABASE_URL)) throw Error('Yerel veritabanı adresi geçersiz.')
  return {DATABASE_URL:e.DATABASE_URL,API_HOST:host,API_PORT:'3001',WEB_ORIGINS:'http://localhost:3000',
    FREIGHTOS_VERSION:s.version+' @'+s.sha.slice(0,8),DOCUMENT_STORAGE_ROOT:join(root,'documents'),LOCAL_MAILBOX:join(root,'mailbox')}
}
function schema(s){
  const prisma=(...args)=>node(join(s.dir,'apps/api'),['node_modules/prisma/build/index.js',...args],config(s),true)
  prisma('migrate','status')
  const hash=createHash('sha256').update(prisma('db','pull','--print')).digest('hex')
  if(s.schema && s.schema!==hash) throw Error('Şema önceki sürümle uyumsuz. Veriler korunuyor.')
  s.schema=hash
}
async function check(port,path,pattern){
  const res=await fetch('http://'+host+':'+port+path,{signal:AbortSignal.timeout(2500),redirect:'error'})
  if(!res.ok || !pattern.test(await res.text())) throw Error('Servis yanıtı geçersiz.')
}
async function healthy(){
  await check(3001,'/api/v1/ready',/ready/)
  await check(3000,'/api/v1/ready',/ready/)
  await check(3000,'/',/<html/i)
}
async function launch(s){
  status('Veritabanı şeması doğrulanıyor',s)
  await startDb(s)
  schema(s)
  await free(3000)
  await free(3001)
  for(const name of ['api','web']){
    const api=name==='api'
    status(api?'Backend başlatılıyor':'Frontend başlatılıyor',s,'PostgreSQL hazır   ·   Backend '+(api?'bekliyor':'hazır')+'   ·   Frontend bekliyor')
    const token='freight-'+randomUUID()
    const args=api?['dist/src/main.js']:['node_modules/next/dist/bin/next','start','-H',host,'-p','3000']
    const p=spawn(process.execPath,['--title='+token,...args],{cwd:join(s.dir,'apps',name),detached:true,windowsHide:true,
      env:{...env,...(api?config(s):{NODE_ENV:'production'})},stdio:['ignore',log,log]})
    await new Promise((ok,fail)=>p.once('spawn',ok).once('error',fail))
    save(name+'.json',{token,pid:p.pid})
    p.unref()
    for(let n=0;n<60;n++){
      await wait(500)
      if(p.exitCode!==null) throw Error(name+' durdu. preview.log dosyasını inceleyin.')
      try{if(api) await check(3001,'/api/v1/ready',/ready/); else await healthy(); break}
      catch(err){if(n===59) throw err}
    }
  }
}
function validateMigrations(old,s){
  const files=x=>join(x.dir,'apps/api/prisma/migrations')
  for(const name of fs.readdirSync(files(old))){
    if(name.endsWith('.toml')) continue
    const sql=x=>fs.readFileSync(join(files(x),name,'migration.sql'))
    if(!sql(old).equals(sql(s))) throw Error('Eski migration değişmiş. Güncelleme engellendi.')
  }
  for(const name of fs.readdirSync(files(s))){
    if(fs.existsSync(join(files(old),name))) continue
    const sql=fs.readFileSync(join(files(s),name,'migration.sql'),'utf8')
    const statements=sql.split(';').map(v=>v.trim()).filter(Boolean)
    if(!statements.length || statements.some(v=>! /^(CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|TYPE)\s|ALTER\s+TABLE\s+(?:"[\w]+"|\w+)\s+ADD\s+(?:COLUMN|CONSTRAINT)\s)/i.test(v))
       || /\b(drop|truncate|delete|update|cascade|rename|execute|do|alter\s+column|insert|select|copy|call|grant|revoke|function|trigger|rule)\b/i.test(sql)) throw Error('Veri kaybı riski olan migration engellendi.')
  }
}
async function prepare(s){
  status('Sürüm indiriliyor')
  if(s.sha!=='f87048e2182ef099ad58cc0defc673e0711e005d'){
    const response=await fetch('https://api.github.com/repos/skairipa08/FreightOS/branches/preview',{
      headers:{'User-Agent':'FreightOS-Preview'},signal:AbortSignal.timeout(12000)})
    const branch=await response.json()
    if(!response.ok || !branch.protected || branch.commit?.sha!==s.sha ||
      !branch.protection?.required_status_checks?.contexts?.includes('quality'))
      throw Error('GitHub koruması doğrulanamadı.')
  }
  git(root,'clone','--depth','1','--single-branch','--branch','preview',repo,s.dir)
  if(git(s.dir,'rev-parse','HEAD')!==s.sha) throw Error('İndirme sırasında sürüm değişti.')
  s.version=read(join(s.dir,'preview/version.json'))?.sprint || '11.5.3'
  if(active) validateMigrations(active,s)
  status('Paketler yükleniyor')
  const pnpm=(...args)=>node(s.dir,[join(root,'pnpm/bin/pnpm.cjs'),...args])
  pnpm('install','--frozen-lockfile')
  status('Uygulama derleniyor')
  pnpm('exec','turbo','run','build','--env-mode=loose')
  stopApps()
  await free(3000)
  await free(3001)
  if(active){
    status('Yedek alınıyor. Önceki veritabanı korunuyor.')
    await startDb(active)
    schema(active)
    stopDb(active)
    if(fs.existsSync(join(active.data,'postmaster.pid'))) throw Error('Veritabanı kapanmadı.')
    fs.cpSync(active.data,s.data,{recursive:true,errorOnExist:true,force:false})
  } else {
    status('Yerel hesaplar hazırlanıyor')
    const secret=()=>randomBytes(32).toString('hex')
    const demo=['DEV_SEED_PASSWORD','ADMIN_PASSWORD','DISPATCH_PASSWORD','VIEWER_PASSWORD','SOUTH_PASSWORD']
      .map(key=>key+'='+randomBytes(24).toString('base64url')).join('\n')
    if(!fs.existsSync('.env')) fs.writeFileSync('.env','DATABASE_URL=postgresql://freightos:'+secret()+'@127.0.0.1:55474/freightos\n'+demo+'\n',{flag:'wx'})
    const pw=join(root,randomUUID())
    fs.writeFileSync(pw,new URL(config(s).DATABASE_URL).password+'\n')
    try{run(join(root,'pg/bin/initdb.exe'),['-D',s.data,'-U','freightos','-A','scram-sha-256','--pwfile='+pw,'-E','UTF8','--locale=C'])}
    finally{fs.unlinkSync(pw)}
  }
  await startDb(s)
  status('Veritabanı güncelleniyor')
  const api=join(s.dir,'apps/api')
  node(api,['node_modules/prisma/build/index.js','migrate','deploy'],config(s))
  if(!active){
    const accounts=require('node:util').parseEnv(fs.readFileSync('.env','utf8'))
    node(api,['dist/seed.js'],{...config(s),DEV_SEED_PASSWORD:accounts.DEV_SEED_PASSWORD})
    node(api,['-e',`
      const db=new (require('@prisma/client').PrismaClient)()
      const {hashPassword}=require('./dist/src/auth')
      async function separate(){
        const organizationId='f205b777-cde0-415d-a19d-94c6635d7b4a'
        const shipper='8248ba82-a90a-47b7-8fd2-de8ce82159c2'
        await db.$transaction(async tx=>{
          for(const id of [organizationId,shipper]){
            await tx.organization.update({where:{id},data:{
              marketplacePilot:true,activities:id===organizationId?['CARRIER','SHIPPER']:['SHIPPER'],
              country:'TR',city:id===organizationId?'Bursa':'İzmir',timeZone:'Europe/Istanbul'
            }})
          }
          await tx.vehicle.create({data:{organizationId,plate:'DEMO 1154',plateKey:'DEMO1154',
            plateCountry:'TR',make:'Demo',model:'Box',type:'RIGID',payloadKg:12000,volumeM3:50,pallets:18}})
          await tx.driver.create({data:{organizationId,firstName:'Deniz',lastName:'Örnek',licenseClass:'C'}})
          for(const [i,cargo] of ['Demo ambalaj','Demo tekstil'].entries()){
            await tx.freightListing.create({data:{organizationId,originCity:'Bursa',originCountry:'TR',
              destinationCity:i?'Manisa':'İzmir',destinationCountry:'TR',cargo,
              pickupDate:new Date(Date.now()+604800000),weightKg:2000+i*500,rateAmount:250+i*40,currency:'EUR'}})
          }
        })
        for(const key of ['ADMIN','DISPATCH','VIEWER','SOUTH']){
          const email=key==='SOUTH'?'owner@south.example.test':key.toLowerCase()+'@north.example.test'
          const passwordHash=await hashPassword(process.env[key+'_PASSWORD'])
          await db.user.update({where:{email},data:{passwordHash}})
        }
      }
      separate().finally(()=>db.$disconnect())
    `],{...config(s),...accounts})
  }
  status('Araç kataloğu hazırlanıyor')
  node(s.dir,['apps/api/dist/catalog-cli.js','seed'],config(s))
  await launch(s)
  s.date=new Date().toLocaleString('tr-TR')
  save('active.json',s)
  try{fs.unlinkSync('pending.json')}catch{warning='Güncelleme tamamlandı. Durum dosyası sonraki açılışta denetlenecek.'}
}
async function main(action){
  const pending=slot('pending.json')
  if(pending || action==='stop'){
    stopApps()
    stopDb(pending)
    stopDb(active)
    if(pending) fs.unlinkSync('pending.json')
    if(action==='stop') return status('Freight OS kapatıldı',active,'PostgreSQL kapalı   ·   Backend kapalı   ·   Frontend kapalı')
  }
  if(!active && fs.existsSync('installed')) throw Error('Son sürüm kaydı eksik. Yeni veritabanı oluşturulmadı.')
  status('GitHub erişimi denetleniyor')
  let sha
  try{
    sha=run('git.exe',['ls-remote','--exit-code',repo,'refs/heads/preview'],root,{},true,[0],15000).split(/\s/)[0]
    if(!/^[0-9a-f]{40}$/.test(sha)) throw Error()
    remote=sha
  }catch{
    if(!active) throw Error('GitHub erişimi gerekli. İnternet bağlantınızı denetleyin.')
    warning='Çevrimdışı · Son çalışan sürüm'
    sha=active.sha
  }
  let current=active
  if(active && sha!==active.sha && (git(active.dir,'rev-parse','HEAD')!==active.sha || git(active.dir,'status','--porcelain'))){
    warning='Yerel değişiklikler korundu. Güncelleme ertelendi.'
    sha=active.sha
  }
  if(sha!==active?.sha){
    const dir=join(root,'releases',randomUUID().slice(0,12))
    const candidate={dir,sha,data:dir+'-db'}
    fs.mkdirSync(join(root,'releases'),{recursive:true})
    save('pending.json',candidate)
    try{await prepare(candidate);current=candidate}
    catch(e){
      stopApps()
      stopDb(candidate)
      fs.unlinkSync('pending.json')
      if(!active) throw e
      warning='Önceki sürüme dönüldü. '+e.message
      await launch(active)
    }
  }else{
    try{
      if(!owned('api')||!owned('web')||pg(active,'status')!==0) throw Error()
      await healthy()
    }catch{stopApps();await launch(active)}
  }
  if(!fs.existsSync('installed')) fs.writeFileSync('installed',current.sha)
  status(warning?'Yerel sürüm hazır':'Sürüm güncel',current,'PostgreSQL hazır   ·   Backend hazır   ·   Frontend hazır')
}
if(require.main===module) main(process.argv[2]).catch(e=>{status(e.message);process.exitCode=1})
module.exports={validateMigrations,free}
