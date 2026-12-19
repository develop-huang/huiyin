const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const EXPECTED_HASH = 'a003bdfef2090c96e7ecb7057dbbe9b8b33066c8b808f39015364e16bb894ab1';
function resolveVoiceProfile(dir, { expectedHash = EXPECTED_HASH } = {}) {
  const audioPath = path.join(dir, 'xiaoxiaoguai_four_refs_v2.wav');
  const metadataPath = path.join(dir, 'xiaoxiaoguai_four_refs_v2.json');
  const audioExists = fs.existsSync(audioPath), metadataExists = fs.existsSync(metadataPath);
  if (!audioExists && !metadataExists) return { kind: 'default', name: '系统参考音色' };
  try {
    if (!audioExists || !metadataExists) throw new Error('missing reference');
    const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
    const hash = crypto.createHash('sha256').update(fs.readFileSync(audioPath)).digest('hex');
    if (hash !== expectedHash || typeof metadata.reference_text !== 'string' || !metadata.reference_text.trim()) throw new Error('invalid reference');
    return { kind: 'custom', name: '小小怪（本地定制音色）', audioPath, text: metadata.reference_text, hash };
  } catch { return { kind: 'error', error: '本地定制音色文件不完整或校验失败，请检查原始音色文件。' }; }
}
module.exports = { resolveVoiceProfile };
