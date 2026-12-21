import { useEffect, useRef, useState } from 'react';
import { AudioLines, FolderOpen } from 'lucide-react';
import type { AssistantProfile } from '../../shared/types';

export function AssistantSettings({ profile, onChange }: { profile: AssistantProfile; onChange: (profile: AssistantProfile) => void }) {
  const [name, setName] = useState(profile.name);
  const [directory, setDirectory] = useState(profile.workingDirectory);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  useEffect(() => { if (!dirty.current) { setName(profile.name); setDirectory(profile.workingDirectory); } }, [profile.name, profile.workingDirectory]);
  async function chooseDirectory() {
    try { const result=await window.huiyinProfile?.chooseDirectory(); if(result?.data?.path) { dirty.current = true; setDirectory(result.data.path); } else if(result && !result.ok) setStatus(result.error || '选择目录失败'); } catch { setStatus('选择目录失败'); }
  }
  async function chooseAvatar() {
    try { const result=await window.huiyinProfile?.chooseAvatar(); if(result?.data?.avatar) { onChange({...profile,avatar:result.data.avatar}); setStatus('头像已更新。'); } else if(result && !result.ok) setStatus(result.error || '选择头像失败'); } catch { setStatus('选择头像失败'); }
  }
  async function save() {
    if (!window.huiyinProfile || busy) return;
    setBusy(true);
    try { const result=await window.huiyinProfile.save({name,workingDirectory:directory}); if(result.ok && result.data) { dirty.current = false; onChange(result.data); setStatus('助手设置已保存。'); } else setStatus(result.error || '保存失败'); }
    catch { setStatus('保存失败，请重试。'); } finally { setBusy(false); }
  }
  return <>
    <div className="settings-section-header"><h2>会音助手</h2><button className="ui-action ui-primary section-save" type="button" disabled={busy || !window.huiyinProfile} onClick={()=>void save()}>{busy ? '保存中…' : '保存设置'}</button></div>
    <p>设置助手名称、头像和工作目录。</p>
    <div className="assistant-profile-avatar">{profile.avatar ? <img src={profile.avatar} alt="助手头像" /> : <span className="agent-chat-avatar"><AudioLines size={18}/></span>}<button className="ui-action" type="button" disabled={!window.huiyinProfile} onClick={()=>void chooseAvatar()}>选择头像</button></div>
    <div className="fields"><label>助手名称<input value={name} maxLength={40} onChange={e=>{ dirty.current = true; setName(e.target.value); }} /></label>
      <label>工作目录<div className="assistant-directory"><input value={directory} readOnly placeholder="选择工作目录" /><button className="ui-action" type="button" disabled={!window.huiyinProfile} onClick={()=>void chooseDirectory()}><FolderOpen size={15}/> 选择文件夹</button></div></label>
    </div>
    <p className="hint">工作目录与会音数据目录分开；当前助手只查询信息。</p><p role="status">{status}</p>
  </>;
}
