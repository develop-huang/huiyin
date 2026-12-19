"""Generate a preview using the selected local model and verified voice reference."""
import contextlib, hashlib, io, json, os, subprocess, sys, tempfile, wave
from pathlib import Path
os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['TRANSFORMERS_OFFLINE'] = '1'
voice = json.load(sys.stdin)
with contextlib.redirect_stdout(sys.stderr):
    import numpy as np
    from mlx_audio.tts.utils import load_model
    model_path = sys.argv[1]
    with tempfile.TemporaryDirectory(prefix='huiyin-voice-') as d:
        text = '你好，这是会音语音测试。'
        if voice['kind'] == 'custom':
            # Use a private copy so the reference cannot change after verification.
            reference = Path(voice['audioPath']).read_bytes()
            if hashlib.sha256(reference).hexdigest() != voice['hash']:
                raise ValueError('reference changed')
            wav = str(Path(d) / 'ref.wav')
            Path(wav).write_bytes(reference)
            ref_text = voice['text']
        elif voice['kind'] == 'default':
            aiff = str(Path(d) / 'ref.aiff'); wav = str(Path(d) / 'ref.wav')
            subprocess.run(['/usr/bin/say', '-o', aiff, text], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            subprocess.run(['/usr/bin/afconvert', '-f', 'WAVE', '-d', 'LEI16@24000', aiff, wav], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            ref_text = text
        else:
            raise ValueError('invalid voice profile')
        model = load_model(model_path)
        pieces = [np.asarray(r.audio, dtype=np.float32).reshape(-1) for r in model.generate(text=text, ref_audio=wav, ref_text=ref_text, lang_code='chinese', max_tokens=2048, stream=False, verbose=False)]
        audio = np.concatenate(pieces)
        if not len(audio) or not np.isfinite(audio).all(): raise ValueError('invalid audio')
        output = io.BytesIO()
        with wave.open(output, 'wb') as out:
            out.setnchannels(1); out.setsampwidth(2); out.setframerate(24000); out.writeframes((np.clip(audio, -1, 1) * 32767).astype('<i2').tobytes())
sys.stdout.buffer.write(output.getvalue())
