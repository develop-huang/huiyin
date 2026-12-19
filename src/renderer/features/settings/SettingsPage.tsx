import type { Dispatch, FormEvent, SetStateAction } from "react";
import { Action } from "../../components/Action";
import type { Settings } from "../../shared/types";

type Props = {
  settings: Settings;
  setSettings: Dispatch<SetStateAction<Settings>>;
  saveSettings: (event: FormEvent) => void;
};
export function SettingsPage({ settings, setSettings, saveSettings }: Props) {
  function field(key: keyof Settings, label: string, placeholder = "") {
    return (
      <label>
        {label}
        <input
          value={settings[key]}
          onChange={(e) => setSettings({ ...settings, [key]: e.target.value })}
          placeholder={placeholder}
        />
      </label>
    );
  }
  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">SETTINGS</div>
          <h1>设置</h1>
          <p>配置会议听记、Agent 和语音回复使用的模型。</p>
        </div>
      </div>
      <form onSubmit={saveSettings}>
        <section className="settings-card">
          <h2>Agent · 云端大语言模型</h2>
          <p>使用 Codex SDK 构建 Agent，连接云端模型。</p>
          <div className="fields">
            {field("provider", "服务商", "例如 OpenAI 或兼容服务")}
            {field("url", "API 地址", "https://…")}
            {field("model", "模型名称", "输入云端模型名称")}
            <label>
              推理强度
              <select
                value={settings.effort}
                onChange={(e) =>
                  setSettings({ ...settings, effort: e.target.value })
                }
              >
                <option value="low">低</option>
                <option value="medium">中</option>
                <option value="high">高</option>
              </select>
            </label>
            <label className="wide">
              Agent 指令
              <textarea
                value={settings.instructions}
                onChange={(e) =>
                  setSettings({ ...settings, instructions: e.target.value })
                }
                placeholder="例如：结合会议内容简洁回答"
              />
            </label>
          </div>
        </section>
        <section className="settings-card">
          <h2>会议听记 · 语音转文字</h2>
          <p>选择会议记录使用的语音识别服务和模型。</p>
          <div className="fields">
            {field("asrProvider", "服务商", "输入服务商")}
            {field("asrModel", "模型名称", "输入流式语音识别模型")}
          </div>
        </section>
        <section className="settings-card">
          <h2>语音回复 · 文本转语音</h2>
          <p>使用 Qwen3-TTS 为 Agent 回答生成语音。</p>
          <div className="fields">
            {field("ttsModel", "模型名称")}
            {field("ttsPath", "本地模型路径", "请选择本机模型路径")}
          </div>
        </section>
        <div className="actions start">
          <Action label="保存设置" submit primary />
          <span className="hint">设置保存在本机；模型接入将在后续实现。</span>
        </div>
      </form>
    </>
  );
}
