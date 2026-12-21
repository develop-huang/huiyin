/// <reference types="vite/client" />
/** Connects the development preview to the local desktop profile service. */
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
