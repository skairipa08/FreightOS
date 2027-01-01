import { execFile } from 'node:child_process';

const image = 'ghcr.io/vroom-project/vroom-docker@sha256:247d5683d6745c755d718a156d16b16aac80baccc276a003a68b986c13883b08';

// Offline operator tool only. Never mount a Docker socket in the API.
export async function solve(input) {
  if (process.env.NODE_ENV !== 'test' || Buffer.byteLength(input) > 65536) throw Error('DISABLED');
  return new Promise((resolve,reject) => {
    const proc = execFile('docker',['run','--pull=never','--rm','--read-only','--network=none',
      '--memory=240m','--cpus=1','--cap-drop=ALL','--security-opt=no-new-privileges',
      '--entrypoint=vroom','-i',image,'-t','1','-l','1'],{timeout:15000,maxBuffer:262144},
      (err,out) => err ? reject(err) : resolve(out));
    proc.stdin.on('error',reject);
    proc.stdin.end(input);
  });
}
