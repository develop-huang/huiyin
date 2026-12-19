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

declare global {
  interface Window {
    huiyinWindow?: { setColorMode: (mode: ColorMode) => void };
  }
}
