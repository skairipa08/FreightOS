import { useEffect, useState } from 'react';
import { privateApi } from './api-client';
import { outbox } from './driver-outbox';

export function useDriverCommand<T,R>(user: string, org: string, trip: string, kind: string,
  enabled: boolean, send: (value:T)=>Promise<R>, recovered: (value:R)=>void) {
  const scope = JSON.stringify(['driver',user,org,trip]);
  const [notice,setNotice] = useState('');
  const queue = async (value:T) => {
    if ((await privateApi.me()).id !== user) throw Error('ACCOUNT_CHANGED');
    return send(value);
  };
  const warn = (err: unknown) => setNotice(err instanceof Error ? err.message : 'ERROR');
  useEffect(() => {
    if (!enabled || !trip || !navigator.locks || !window.indexedDB) return;
    let active = true;
    let running = false;
    async function resume() {
      if (running || !navigator.onLine) return;
      running = true;
      try {
        const result = await outbox(scope,kind,queue,'resume');
        if (active && result !== undefined) {
          setNotice('');
          recovered(result);
        }
      } catch (err) { if (active) warn(err); }
      finally { running = false; }
    }
    const timer = setInterval(resume,30000);
    window.addEventListener('online',resume);
    void resume();
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('online',resume);
    };
    // The command and recovery callback belong to this specific trip and account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope,kind,enabled,trip]);
  return {
    async submit(value:T) {
      if (!enabled || !navigator.locks || !window.indexedDB) return send(value);
      try {
        const result = await outbox(scope,kind,queue,{enqueue:value});
        if (result === undefined) throw Error('PENDING');
        setNotice('');
        return result;
      } catch (err) { warn(err); throw err; }
    },
    feedback: notice && <div role="status">
      {notice === 'PENDING' ? 'Gönderim bekliyor. Bağlantı geldiğinde bu ekranda tekrar denenecek.' :
        notice === 'HELD' ? <>Kayıt bekletildi. Sunucu kaydını kontrol edin.
          <button type="button" onClick={async () => {
            if (!window.confirm('Bekletilen yerel kaydı silip yeniden hazırlamak istiyor musunuz?')) return;
            await outbox(scope,kind,queue,'discard');
            setNotice('');
          }}>Yerel kaydı sil</button></> : 'Yerel kayıt kullanılamıyor. Sunucudaki son durumu kontrol edin.'}
    </div>,
  };
}
