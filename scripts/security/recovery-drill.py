"""Offline PostgreSQL + document recovery test. Requires pre-reviewed local images."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
DEPLOY = ROOT / 'infrastructure/deploy'
project = 'fos09' + secrets.token_hex(8)
db_image = os.environ['DRILL_POSTGIS_IMAGE']
api_image = os.environ['DRILL_API_IMAGE']
web_image = os.environ['DRILL_WEB_IMAGE']
env = {k: v for k, v in os.environ.items() if k.upper() in
       {'PATH','USERPROFILE','HOME','SYSTEMROOT','TEMP','TMP','APPDATA','LOCALAPPDATA','PROGRAMDATA','PROGRAMFILES','PROGRAMFILES(X86)','PROGRAMW6432','COMSPEC','PATHEXT','SYSTEMDRIVE','WINDIR'}}
env.update(COMPOSE_PROJECT_NAME=project, FOS_ENV=project, FOS_INGRESS_PREFIX='172.30.250', APP_DOMAIN='isolated.example.test',
           POSTGRES_DB='freightos_restore_drill', POSTGRES_USER='bootstrap',
           COMPOSE_DISABLE_ENV_FILE='1', FOS_WRITERS_STOPPED='yes')


def run(*cmd, data=None, reject=False, timeout=100):
    result = subprocess.run(cmd, input=data, capture_output=True, env=env, cwd=ROOT, timeout=timeout)
    if (result.returncode == 0) == reject:
        raise RuntimeError('unexpected exit for ' + ' '.join(str(x) for x in cmd[:4]) +
                           ' code=' + str(result.returncode))
    return result.stdout.decode(errors='replace').strip()


def compose(*args, **kwargs):
    return run('docker', 'compose', *args, **kwargs)


def sql(service, role, statement, reject=False):
    return compose('exec', '-T', service, 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1',
                   '-d', env['POSTGRES_DB'], '-U', role, '-c', statement, reject=reject)


def check(ok, label):
    if not ok:
        raise RuntimeError(label)
    print('PASS', label, flush=True)


def drill(tmp):
    folder = Path(tmp)
    for name in ('bootstrap','migrator','runtime','reader','mfa','providers','recovery','wrong'):
        path = folder / name
        path.write_text(secrets.token_hex(32) if name != 'providers' else '')
        # Private 0700 directory. Synthetic bind files need read access from both container UIDs.
        path.chmod(0o400 if name in ('recovery','wrong') else 0o444)
    env.update(FOS_SECRET_DIR=folder.as_posix(), CADDY_STATE_DIR=folder.as_posix())
    for image in (db_image, api_image, web_image):
        run('docker','image','inspect',image,'--format','{{.Id}}')
    base = DEPLOY / 'compose.production.yaml'
    env['COMPOSE_FILE'] = str(base)
    config = json.loads(compose('--profile','backup','--profile','disabled-edge','config','--format','json'))
    services = config['services']
    check(config['name'] == project and all(
        svc.get('user') and not svc['user'].startswith('0') and svc.get('read_only') and
        'ALL' in svc.get('cap_drop', []) and svc.get('mem_limit') and svc.get('pids_limit') and
        (name == 'caddy' or not svc.get('ports')) for name, svc in services.items()), 'restricted topology')
    check(set(services['database']['networks']) == {'internal'} and
          set(services['web']['networks']) == {'frontend'} and
          set(services['caddy']['networks']) == {'frontend','edge','identity'}, 'private database and scanner')
    # Internal DB network only. No provider egress, published ports or real service credentials.
    import copy
    subset = {n:services[n] for n in ('database','backup','migrate','api','web')}
    for name, svc in subset.items():
        svc.pop('build',None)
        svc.pop('profiles',None)
        svc.pop('depends_on',None)
        image = {'api':api_image,'migrate':api_image,'web':web_image}.get(name,db_image)
        svc.update(image=image, pull_policy='never',restart='no')
    subset['api']['networks']={'internal':None}
    subset['web'].pop('networks')
    subset['web']['network_mode']='none'
    for name in ('api','web'):
        subset[name]['healthcheck'].update(interval='2s',start_period='10s')
    subset['migrate']['volumes'].append({'type':'bind','source':(ROOT/'apps/api/prisma').as_posix(),
                                        'target':'/app/apps/api/prisma','read_only': True})
    target = copy.deepcopy(subset['database'])
    target.pop('networks')
    target['environment']['FOS_ENV']=project
    target['network_mode']='none'
    target['volumes']=[v for v in target['volumes'] if v['type']=='bind']
    target['volumes'].append({'type':'bind','source':(DEPLOY/'restore-drill.sh').as_posix(),
                              'target':'/drill.sh','read_only':True})
    target['tmpfs'] += ['/var/lib/postgresql/data:uid=70,gid=70,mode=0700','/backups:uid=1000,gid=1000,mode=0700']
    subset['restore']=target
    config.update(services=subset, networks={'internal':config['networks']['internal']})
    # Fence teardown before creating anything. Only random, project-owned names are valid.
    for group in ('networks','volumes'):
        for resource in config[group].values():
            if resource.get('external') or not resource['name'].startswith(project+'_'):
                raise RuntimeError('Drill requires isolated resources')
    overlay = folder/'drill.json'
    overlay.write_text(json.dumps(config))
    env['COMPOSE_FILE']=str(overlay)
    start=time.monotonic()
    try:
        compose('up','-d','--no-build','--wait','--wait-timeout','60','database','restore')
        print('PASS isolated fresh clusters',flush=True)
        compose('run','--rm','-T','migrate')
        count = sql('database','fos_api','SELECT count(*) FROM "BillingCatalog"')
        check(int(count)>0,'application migrations and catalog')
        sql('database','fos_api','CREATE TABLE forbidden(i int)',True)
        sql('database','fos_api','SELECT * FROM "_prisma_migrations"',True)
        sql('database','fos_migrate','CREATE TABLE drill_entry (amount numeric(12,2));')
        sql('database','fos_api','INSERT INTO drill_entry VALUES (1234.56)')
        sql('database','fos_backup','SET default_transaction_read_only=off; DELETE FROM drill_entry',True)
        check(sql('database','fos_backup','SELECT amount FROM drill_entry')=='1234.56','runtime and reader privileges')
        # Populate only the isolated volume with a synthetic document.
        volume=project+'_private-documents'
        compose('create','--no-build','backup')
        owner=run('docker','volume','inspect',volume,'--format','{{index .Labels "com.docker.compose.project"}}')
        check(owner==project,'owned private volume')
        def doc(user, command, reject=False):
            return run('docker','run','--rm','--network','none','--pull','never','--user',user,
                       '--cap-drop','ALL',*(['--cap-add','CHOWN'] if user=='0' else []),'-v',volume+':/docs','--entrypoint','sh',db_image,'-ec',command,reject=reject)
        doc('0','chmod 700 /docs; chown 1000:1000 /docs')
        doc('1000','umask 077; echo synthetic-A > /docs/proof')
        doc('1001','cat /docs/proof',True)
        check(doc('1000','cat /docs/proof')=='synthetic-A','private document permissions')
        cli = str(DEPLOY/'recovery.mjs')
        key = folder/'recovery'
        archive = folder/'generation.enc'
        opened = folder/'verified.tar'
        run('node',cli,'backup',key,archive,reject=True)
        check(not archive.exists() and not (folder/'freightos_backup.prom').exists(),'unmarked storage fails closed')
        doc('1000','umask 077; echo '+project+' > /docs/.fos-environment')
        compose('up','-d','--no-build','--wait','--wait-timeout','45','api','web')
        check('ready' in compose('exec','-T','api','wget','-qO-','http://127.0.0.1:3001/api/v1/ready'),
              'non-root API and web health')
        run('node',cli,'backup',key,archive,reject=True)
        check(not archive.exists(),'running writer rejected')
        compose('stop','api','web')
        run('node',cli,'backup',key,archive)
        check(b'synthetic-A' not in archive.read_bytes(),'sealed generation')
        run('node',cli,'open',folder/'wrong',archive,opened,reject=True)
        damaged=bytearray(archive.read_bytes())
        damaged[-1] ^= 1
        (folder/'damaged').write_bytes(damaged)
        run('node',cli,'open',key,folder/'damaged',opened,reject=True)
        check(not opened.exists(),'wrong key and tampering fail closed')
        sql('database','fos_api','UPDATE drill_entry SET amount=999.01')
        doc('1000','echo synthetic-B > /docs/proof')
        run('node',cli,'open',key,archive,opened)
        for task,uid in [('database','70'),('documents','1000')]:
            args=('exec','-T','--user',uid,'restore','sh','/drill.sh',task)
            print(compose(*args,data=opened.read_bytes()),flush=True)
            compose(*args,data=opened.read_bytes(),reject=True)
        for cluster in ('database', 'restore'):
            for table in ('AuditLog', 'SecurityEvent'):
                sql(cluster,'fos_api',f'DELETE FROM "{table}" WHERE false',True)
                sql(cluster,'fos_api',f'UPDATE "{table}" SET id=id WHERE false',True)
            sql(cluster,'fos_api','SELECT * FROM "AuditLog" LIMIT 0',True)
            sql(cluster,'fos_api',"""SELECT * FROM public.sec95_maubymonth(
                ARRAY[]::text[],CURRENT_DATE,CURRENT_DATE,'ALL')""")
            sql(cluster,'fos_api',"""INSERT INTO "AuditLog"(id,"requestId",action)
                VALUES(gen_random_uuid(),gen_random_uuid(),'LOGIN_FAILED') RETURNING id""")
        print('PASS append-only audit privileges before and after restore',flush=True)
        check(sql('restore','fos_api','SELECT amount FROM drill_entry')=='1234.56' and
              sql('database','fos_api','SELECT amount FROM drill_entry')=='999.01','rollback and source preservation')
        for user in ('fos_api','fos_backup'):
            sql('restore',user,'DROP TABLE drill_entry',True)
        check(compose('exec','-T','--user','1000','restore','cat','/backups/restored/proof')=='synthetic-A'
              and doc('1000','cat /docs/proof')=='synthetic-B','document rollback and original retained')
        compose('exec','-T','--user','1001','restore','cat','/backups/restored/proof',reject=True)
        print('PASS restore isolation, repeat rejection and cleanup scope',round(time.monotonic()-start,1),'seconds')
    finally:
        if json.loads(compose('config','--format','json'))['name'] == project:
            compose('down','--volumes','--timeout','4')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix=project) as tmp:
        drill(tmp)
