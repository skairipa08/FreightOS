import { createServer } from 'node:net';

export async function withCleanScan(bytes: Buffer, run: () => Promise<void>): Promise<void> {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);
  const frame = Buffer.concat([Buffer.from('zINSTREAM\0'), size, bytes, Buffer.alloc(4)]);
  const scanner = createServer(socket => {
    socket.setTimeout(5000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    let received = 0;
    socket.on('data', chunk => {
      if (!frame.subarray(received, received + chunk.length).equals(chunk)) return socket.destroy();
      received += chunk.length;
      if (received === frame.length) socket.end('stream: OK\0');
    });
  });
  await new Promise<void>((done, fail) => scanner.once('error', fail).listen(43316, '127.0.0.1', done));
  try {
    await run();
  } finally {
    await new Promise<void>(done => scanner.close(() => done()));
  }
}
