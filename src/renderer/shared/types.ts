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
export type Page = "home" | "history" | "meeting" | "settings";
export type ColorMode = "light" | "dark";
export type RuntimeInfo = {
  ok: true;
  asr: {
    runtime: string; modelName: string; pythonPath: string; modelPath: string;
    vadPath: string; pythonPresent: boolean; modelPresent: boolean; vadPresent: boolean;
  };
  ttsCandidate: { modelName: string; modelPath: string } | null;
};

export type LocalModel = {id: string; name: string; size: string; description: string; badge: string; tags: string[]; installed: boolean; source?: "local" | "downloaded" | null; selected: boolean; job?: {state: string; error?: string; received?: number; total?: number} | null};
export type ModelStatus = { ok: boolean; name?: string; ready?: boolean; canceled?: boolean; error?: string; models?: LocalModel[]; localModels?: {id:string; name:string; selected:boolean}[]; custom?: {name:string; selected:boolean} | null };

declare global {
  interface Window {
    huiyinModels?: {
      status: (kind: "asr" | "tts") => Promise<ModelStatus>;
      choose: (kind: "asr" | "tts") => Promise<ModelStatus>;
      download: (kind: "asr" | "tts", id: string) => Promise<ModelStatus>;
      use: (kind: "asr" | "tts", id: string) => Promise<ModelStatus>;
      cancel: (kind: "asr" | "tts", id: string) => Promise<ModelStatus>;
      save: (kind: "asr" | "tts") => Promise<ModelStatus>;
    };
    huiyinAgent?: {
      status: () => Promise<{ ok: boolean; model?: string; url?: string; origin?: string; hasKey?: boolean }>;
      models: (input: { url: string; key: string; allowInsecure: boolean }) => Promise<{ ok: boolean; models?: string[]; error?: string }>;
      save: (input: { url: string; key: string; model: string }) => Promise<{ ok: boolean; error?: string }>;
      ask: (input: { question: string; context: string; allowInsecure: boolean }) => Promise<{ ok: boolean; text?: string; error?: string }>;
      cancel: () => Promise<{ ok: boolean }>;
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
