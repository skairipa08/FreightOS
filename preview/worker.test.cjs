const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {join}=require('node:path')
const {validateMigrations,free}=require('./worker.cjs')

test('old migrations are immutable, unsafe additions fail closed',t=>{
  const temp=fs.mkdtempSync(join(require('node:os').tmpdir(),'fos-'))
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}))
  const old={dir:join(temp,'old')},next={dir:join(temp,'next')}
  function write(s,id,sql){
    const dir=join(s.dir,'apps/api/prisma/migrations',id)
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(join(dir,'migration.sql'),sql)
  }
  for(const s of [old,next]) write(s,'001','CREATE TABLE a (id INT);')
  write(next,'002','CREATE TABLE b (id INT);')
  validateMigrations(old,next)
  for(const sql of ['DROP TABLE a','TRUNCATE a','DELETE FROM a','UPDATE a SET id=1','ALTER TABLE a ALTER COLUMN id TYPE TEXT','DO $$ BEGIN END $$']){
    write(next,'002',sql)
    assert.throws(()=>validateMigrations(old,next),/engellendi/)
  }
  write(next,'001','changed')
  assert.throws(()=>validateMigrations(old,next),/değişmiş/)
})
test('busy loopback listener survives',async t=>{
  const server=require('node:net').createServer()
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  t.after(()=>server.close())
  await assert.rejects(free(server.address().port),/dolu/)
  assert(server.listening)
})

test('all four Windows entry points pass literal ASCII actions',()=>{
  for(const action of ['install','start','update','stop']){
    const cmd=fs.readFileSync(join(__dirname,'..',action.toUpperCase()+'_FREIGHTOS.cmd'),'utf8')
    assert(cmd.trim().endsWith('preview\\launcher.ps1" '+action))
    assert(!/[^\x00-\x7f]/.test(cmd))
  }
})
