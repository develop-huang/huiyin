/// <reference types="vite/client" />
/** Connects the web UI to the same backend used by the desktop UI. */
export function installPreviewProfileBridge() {
  if (!import.meta.env.DEV || window.huiyinProfile || window.location.origin !== 'http://127.0.0.1:4178') return;
  async function request<T extends {ok:boolean}>(action: string, input?: unknown): Promise<T> {
    try {
      const response = await fetch('/__huiyin_profile', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-huiyin-preview': '1' }, body: JSON.stringify({ action, input }),
      });
      if (!response.ok) throw new Error('unavailable');
      return await response.json();
    } catch { return {ok:false,error:'无法连接会音桌面端，请先启动桌面应用。'} as unknown as T; }
  }
  async function storageRequest<T extends {ok:boolean}>(action: string, ...args: unknown[]): Promise<T> {
    try {
      const response = await fetch('/__huiyin_profile', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-huiyin-preview': '1' }, body: JSON.stringify({action,args}),
      });
      if (!response.ok) throw new Error('unavailable');
      return await response.json();
    } catch { return {ok:false,error:'无法连接会音桌面端，请先启动桌面应用。'} as unknown as T; }
  }
  type Progress = {requestId:string;text:string};
  const progressListeners = new Set<(data:Progress) => void>();
  async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
    try {
      const response = await fetch('/__huiyin_profile', {
        method:'POST', headers:{'content-type':'application/json','x-huiyin-preview':'1'}, body:JSON.stringify({action:'invoke',channel,args}),
      });
      if (!response.ok) throw new Error('unavailable');
      if (!response.headers?.get('content-type')?.includes('application/x-ndjson')) return await response.json();
      const reader = response.body?.getReader();
      if (!reader) throw new Error('missing stream');
      const decoder = new TextDecoder();
      let pending = '', result: T | undefined;
      try {
        while (true) {
          const {value,done} = await reader.read();
          pending += decoder.decode(value, {stream:!done});
          const lines = pending.split('\n'); pending = lines.pop() || '';
          for (const line of lines) {
            if (!line.trim()) continue;
            const item = JSON.parse(line);
            if (item.type === 'progress') for (const listener of progressListeners) listener(item.data);
            if (item.type === 'result') result = item.data;
          }
          if (done) break;
        }
      } finally { reader.releaseLock(); }
      if (result === undefined) throw new Error('incomplete stream');
      return result;
    } catch { return {ok:false,error:'无法连接会音后端，请确认会音正在运行。'} as T; }
  }
  window.huiyinModels = {
    status: kind => invoke('huiyin:models:status',kind),
    choose: kind => invoke('huiyin:models:choose',kind),
    download: (kind,id) => invoke('huiyin:models:download',kind,id),
    use: (kind,id) => invoke('huiyin:models:use',kind,id),
    cancel: (kind,id) => invoke('huiyin:models:cancel',kind,id),
    save: kind => invoke('huiyin:models:save',kind),
  };
  window.huiyinSpeech = {
    status: () => invoke('huiyin:speech:status'),
    async preview() {
      const result = await invoke<{ok:boolean;audio?:number[];error?:string}>('huiyin:speech:preview');
      return {...result,audio:result.audio ? new Uint8Array(result.audio) : undefined};
    },
  };
  window.huiyinTranscription = {
    runtimeInfo: () => invoke('huiyin:transcription:runtime-info'),
    start: () => invoke('huiyin:transcription:start'),
    push: audio => invoke('huiyin:transcription:push',Array.from(new Uint8Array(audio))),
    stop: () => invoke('huiyin:transcription:stop'),
  };
  window.huiyinAgent = {
    status: () => invoke('huiyin:agent:status'),
    models: input => invoke('huiyin:agent:models',input),
    save: input => invoke('huiyin:agent:save',input),
    ask: input => invoke('huiyin:agent:ask',input),
    cancel: () => invoke('huiyin:agent:cancel'),
    onProgress: listener => { progressListeners.add(listener); return () => { progressListeners.delete(listener); }; },
  };
  window.huiyinStorage = {
    readMeetings: () => storageRequest('storageReadMeetings'),
    getPreferences: () => storageRequest('storageGetPreferences'),
    savePreferences: input => storageRequest('storageSavePreferences', input),
    saveMeetings: meetings => storageRequest('storageSaveMeetings', meetings),
    deleteMeeting: id => storageRequest('storageDeleteMeeting', id),
    getSummary: id => storageRequest('storageGetSummary', id),
    saveSummary: (id, content) => storageRequest('storageSaveSummary', id, content),
    listConversations: () => storageRequest('storageListConversations'),
    createConversation: id => storageRequest('storageCreateConversation', id),
    appendMessage: message => storageRequest('storageAppendMessage', message),
  };
  window.huiyinMcp = {
    async getConfig() {
      try {
        const response = await fetch('/__huiyin_profile', {method:'POST', headers:{'content-type':'application/json','x-huiyin-preview':'1'}, body:JSON.stringify({action:'mcpConfig'})});
        if (!response.ok) throw new Error('unavailable');
        return await response.json();
      } catch { return {available:false,reason:'无法连接会音桌面端，请先启动桌面应用。'}; }
    },
  };
  window.huiyinAgentSettings = {
    status: () => request('agentStatus'),
    save: input => request('agentSave', input),
    models: input => request('agentModels', input),
  };
  window.huiyinProfile = {
    async read() {
      let result = await request<{ok:boolean;data?:import('../../shared/types').AssistantProfile;error?:string}>('read');
      for (let attempt = 0; !result.ok && attempt < 5; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 400));
        result = await request('read');
      }
      return result;
    },
    save: input => request('save', input),
    chooseDirectory: () => request('directory'),
    chooseAvatar: () => request('avatar'),
  };
}
