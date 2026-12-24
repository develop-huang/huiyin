const fs = require('node:fs');
const path = require('node:path');

const MLX_MODELS = [
  {id:'whisper-base',kind:'asr',repo:'mlx-community/whisper-base-mlx',name:'Whisper Base',size:'约 137 MB',description:'体积小、速度快，适合日常简短对话。',badge:'轻量', tags:['本地','多语言','停顿后出字']},
  {id:'whisper-small',kind:'asr',repo:'mlx-community/whisper-small-mlx',name:'Whisper Small',size:'约 459 MB',description:'速度和识别效果较均衡，适合一般会议。',badge:'推荐',tags:['本地','多语言','停顿后出字']},
  {id:'whisper-turbo',kind:'asr',repo:'mlx-community/whisper-large-v3-turbo',name:'Whisper Large V3 Turbo',size:'约 1.5 GB',description:'更大的多语言模型，适合注重识别效果的会议。',badge:'高质量',tags:['本地','多语言','停顿后出字']},
  {id:'qwen-06b',kind:'tts',repo:'mlx-community/Qwen3-TTS-12Hz-0.6B-Base-8bit',name:'Qwen3-TTS 0.6B',size:'约 1.85 GB',description:'较小的本地语音合成模型，生成速度较快。',badge:'轻量',tags:['本地','语音合成']},
  {id:'qwen-17b',kind:'tts',repo:'mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit',name:'Qwen3-TTS 1.7B',size:'约 2.89 GB',description:'较大的本地语音合成模型，需要更多存储空间。',badge:'高质量',tags:['本地','语音合成']},
];
const MLX_DEFAULTS = {asr:'whisper-small',tts:'qwen-17b'};

const CPU_MODELS = [
  {id:'ct2-whisper-base',kind:'asr',repo:'pengzhendong/faster-whisper-base',name:'Whisper Base',size:'约 145 MB',description:'适合 CPU 的轻量多语言模型，推荐先用它开始听记。',badge:'推荐',tags:['本地','CPU','多语言']},
  {id:'ct2-whisper-small',kind:'asr',repo:'pengzhendong/faster-whisper-small',name:'Whisper Small',size:'约 485 MB',description:'识别效果更好，但 CPU 处理每段语音所需时间更长。',badge:'高质量',tags:['本地','CPU','多语言']},
];

function validateModel(kind, folder, format = 'mlx') {
  try {
    if (!path.isAbsolute(folder) || !fs.statSync(folder).isDirectory()) return false;
    const c=JSON.parse(fs.readFileSync(path.join(folder,'config.json'),'utf8'));
    if (!c || typeof c !== 'object' || Array.isArray(c)) return false;
    if (format === 'ctranslate2') return kind === 'asr' && ['model.bin', 'config.json', 'tokenizer.json', 'vocabulary.txt'].every(name => fs.statSync(path.join(folder, name), {throwIfNoEntry:false})?.isFile()) && fs.statSync(path.join(folder, 'model.bin')).size > 0;
    if (kind==='asr') return c.model_type==='whisper' && ['weights.npz','weights.safetensors'].some(f=>fs.statSync(path.join(folder,f),{throwIfNoEntry:false})?.isFile());
    if (kind==='tts') return c.model_type==='qwen3_tts' && fs.statSync(path.join(folder,'model.safetensors'),{throwIfNoEntry:false})?.isFile() && fs.statSync(path.join(folder,'speech_tokenizer','model.safetensors'),{throwIfNoEntry:false})?.isFile();
    return false;
  } catch { return false; }
}

function getModelCatalog(platform = process.platform) {
  if (platform === 'win32') return {models:CPU_MODELS, defaults:{asr:'ct2-whisper-base'}, format:'ctranslate2', ttsSupported:false};
  return {models:MLX_MODELS, defaults:MLX_DEFAULTS, format:'mlx', ttsSupported:true};
}
module.exports = {getModelCatalog, validateModel, MLX_MODELS};
