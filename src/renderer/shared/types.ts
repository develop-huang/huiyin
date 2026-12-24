import type { ReasoningEffort } from './reasoning';
export type Note = { id: string; text: string; time: number };
export type Meeting = {
  id: string;
  title: string;
  time: number;
  notes: Note[];
};
export type Settings = {
  provider: string;
  url: string;
  model: string;
  effort: string;
  instructions: string;
  asrProvider: string;
  asrModel: string;
  ttsModel: string;
  ttsPath: string;
};
export type Page = "home" | "history" | "meeting" | "settings" | "mcp";
export type ColorMode = "light" | "dark";
export type AssistantProfile = { name: string; workingDirectory: string; avatar: string };
export type RuntimeInfo = {
  ok: true;
  asr: {
    runtime: string; modelName: string; pythonPath: string; modelPath: string;
    vadPath: string; pythonPresent: boolean; modelPresent: boolean; vadPresent: boolean;
  };
  ttsCandidate: { modelName: string; modelPath: string } | null;
};

export type LocalModel = {id: string; name: string; size: string; description: string; badge: string; tags: string[]; installed: boolean; source?: "local" | "downloaded" | null; selected: boolean; job?: {state: string; error?: string; received?: number; total?: number} | null};
export type ModelStatus = { ok: boolean; supported?: boolean; name?: string; ready?: boolean; canceled?: boolean; error?: string; models?: LocalModel[]; localModels?: {id:string; name:string; selected:boolean}[]; custom?: {name:string; selected:boolean} | null };

declare global {
  interface Window {
    huiyinMeetingControl?: {
      onRequest: (listener: (request: { id: string; action: 'start' | 'current' | 'stop'; title?: string; limit?: number; offset?: number }) => void) => () => void;
      reply: (id: string, result: { ok: boolean; error?: string; [key: string]: unknown }) => void;
    };
    huiyinMcp?: { copy?: (text: string) => Promise<{ok:boolean}>; getConfig: () => Promise<{available: boolean; reason?: string; config?: {mcpServers: Record<string, {command: string; args: string[]; env: Record<string, string>}>}}> };
    huiyinProfile?: {
      read: () => Promise<{ok:boolean; data?:AssistantProfile; error?:string}>;
      save: (input:{name:string;workingDirectory:string}) => Promise<{ok:boolean; data?:AssistantProfile; error?:string}>;
      chooseDirectory: () => Promise<{ok:boolean;data?:{path?:string;canceled?:boolean};error?:string}>;
      chooseAvatar: () => Promise<{ok:boolean;data?:{avatar?:string;canceled?:boolean};error?:string}>;
    };
    huiyinStorage?: {
      readMeetings: () => Promise<{ok: boolean; data?: Meeting[]; error?: string}>;
      getPreferences: () => Promise<{ok:boolean;data?:{colorMode:ColorMode};error?:string}>;
      savePreferences: (input:{colorMode:ColorMode}) => Promise<{ok:boolean;data?:{colorMode:ColorMode};error?:string}>;
      saveMeetings: (meetings: Meeting[]) => Promise<{ok: boolean; error?: string}>;
      deleteMeeting: (id: string) => Promise<{ok: boolean; error?: string}>;
      getSummary: (id:string) => Promise<{ok:boolean;data?:{content:string;createdAt:number}|null;error?:string}>;
      saveSummary: (id:string,content:string) => Promise<{ok:boolean;data?:{content:string;createdAt:number};error?:string}>;
      listConversations: () => Promise<{ok: boolean; data?: {id:string; title:string; messages:{id:string; role:"user" | "assistant"; text:string}[]}[]; error?: string}>;
      createConversation: (id: string) => Promise<{ok: boolean; error?: string}>;
      appendMessage: (message: {conversationId:string; id:string; role:"user" | "assistant"; text:string; meetingId:string | null}) => Promise<{ok: boolean; error?: string}>;
    };
    huiyinModels?: {
      status: (kind: "asr" | "tts") => Promise<ModelStatus>;
      choose: (kind: "asr" | "tts") => Promise<ModelStatus>;
      download: (kind: "asr" | "tts", id: string) => Promise<ModelStatus>;
      use: (kind: "asr" | "tts", id: string) => Promise<ModelStatus>;
      cancel: (kind: "asr" | "tts", id: string) => Promise<ModelStatus>;
      save: (kind: "asr" | "tts") => Promise<ModelStatus>;
    };
    huiyinAgentSettings?: Pick<NonNullable<Window["huiyinAgent"]>, "status" | "models" | "save">;
    huiyinAgent?: {
      status: () => Promise<{ ok: boolean; model?: string; url?: string; origin?: string; hasKey?: boolean; reasoningEfforts?: ReasoningEffort[]; reasoningByModel?: Record<string,ReasoningEffort[]> }>;
      models: (input: { url: string; key: string; allowInsecure: boolean }) => Promise<{ ok: boolean; models?: string[]; error?: string }>;
      save: (input: { url: string; key: string; model: string; reasoningEfforts: ReasoningEffort[] }) => Promise<{ ok: boolean; error?: string }>;
      ask: (input: { question: string; context: string; conversationId: string; contextId: string | null; requestId: string; effort: ReasoningEffort; allowInsecure: boolean }) => Promise<{ ok: boolean; text?: string; error?: string }>;
      cancel: () => Promise<{ ok: boolean }>;
      onProgress: (listener: (data: {requestId:string; text:string}) => void) => () => void;
    };
    huiyinSpeech?: {
      status: () => Promise<{ ok: boolean; voice?: string; error?: string }>;
      preview: () => Promise<{ ok: boolean; audio?: Uint8Array; error?: string }>;
    };
    huiyinWindow?: { setColorMode: (mode: ColorMode) => void };
    huiyinTranscription?: {
      runtimeInfo: () => Promise<RuntimeInfo | { ok: false }>;
      start: () => Promise<{ ok: boolean; error?: string }>;
      push: (audio: ArrayBuffer) => Promise<{ ok: boolean; texts?: string[]; error?: string }>;
      stop: () => Promise<{ ok: boolean; texts?: string[]; error?: string }>;
    };
  }
}
