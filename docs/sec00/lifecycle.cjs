// Run from .sec00 after preparing the pgTAP files. No service ports or host mounts.
const {execFileSync} = require('node:child_process')
const {GenericContainer,Wait} = require(process.cwd()+'/node_modules/testcontainers')
const image='postgis/postgis@sha256:01a6a70e41e6c4467c8f55f6063555ed72db2d6662cd0d571040d42eadaeb6f6'
const name='sec00-'+require('node:crypto').randomUUID()
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8'}).trim()
docker('image','inspect',image)
async function check(){
  let db
  try {
    db=await new GenericContainer(image).withName(name).withNetworkMode('none')
      .withEnvironment({POSTGRES_DB:'sec00',POSTGRES_PASSWORD:require('node:crypto').randomUUID()})
      .withCopyFilesToContainer(['pgtap.control','pgtap--1.3.4.sql'].map(source=>({
        source,target:'/usr/share/postgresql/17/extension/'+source
      })))
      .withWaitStrategy(Wait.forLogMessage('database system is ready to accept connections',2)).start()
    const result=await db.exec(['psql','-U','postgres','-d','sec00','-XAt','-v','ON_ERROR_STOP=1','-c',
      "CREATE EXTENSION pgtap; SELECT extversion FROM pg_extension WHERE extname='pgtap'; SELECT plan(1); SELECT is(2+2,4,'sum'); SELECT * FROM finish();"])
    console.log(result.output)
    if(result.exitCode || !result.output.includes('1.3.4') || !/^ok 1 - sum$/m.test(result.output) || result.output.includes('not ok')) throw Error('TAP failed')
  } finally {
    if(db) await db.stop({remove:true,removeVolumes:true})
    if(docker('ps','-aq','--filter','name=^/'+name+'$')) docker('rm','-fv',name)
    if(docker('ps','-aq','--filter','name=^/'+name+'$')) throw Error('cleanup')
    console.log('removed')
  }
}
check().catch(e=>{console.error(e.message);process.exitCode=1})
