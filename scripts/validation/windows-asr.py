"""Validate the bundled executable against an existing speech WAV; generates no audio."""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import time
import sys
import wave


def validate(runtime, model, sample):
    with wave.open(str(sample), 'rb') as audio:
        if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 16000):
            raise ValueError('Provide an existing mono 16 kHz PCM16 speech WAV')
        pcm = audio.readframes(audio.getnframes())
    messages = []
    for offset in range(0, len(pcm), 64000):
        messages.append({'id':str(len(messages)+1),'op':'feed','audio':base64.b64encode(pcm[offset:offset+64000]).decode()})
    messages.append({'id':str(len(messages)+1),'op':'finish'})
    env = dict(os.environ)
    for name in ('PYTHONPATH','PYTHONHOME','CONDA_PREFIX','VIRTUAL_ENV'):
        env.pop(name,None)
    env['PATH'] = str(Path(env.get('SystemRoot','C:/Windows'))/'System32')
    started = time.perf_counter()
    result = subprocess.run([str(runtime/'huiyin-asr.exe'),'--backend','faster-whisper',str(model),
                             str(runtime/'_internal/faster_whisper/assets/silero_vad_v6.onnx')],
                            input=''.join(json.dumps(message)+'\n' for message in messages).encode(),
                            capture_output=True,env=env,timeout=120)
    elapsed = time.perf_counter()-started
    if result.returncode:
        raise RuntimeError(f'Worker exited {result.returncode}: {result.stderr.decode(errors="replace")}')
    replies = [json.loads(line) for line in result.stdout.splitlines()]
    assert len(replies)==len(messages), replies
    for request,reply in zip(messages,replies):
        assert reply['id']==request['id'] and 'error' not in reply, reply
    texts = [text for reply in replies for text in reply['texts']]
    assert texts, 'No speech was recognized'
    return {'sample':sample.name,'audioSeconds':len(pcm)/32000,'elapsedSeconds':round(elapsed,3),
            'texts':texts,'externalPythonRequired':False,'cleanPath':True}


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--runtime',type=Path,required=True)
    parser.add_argument('--model',type=Path,required=True)
    parser.add_argument('--sample',type=Path,required=True)
    args=parser.parse_args()
    print(json.dumps(validate(args.runtime.resolve(),args.model.resolve(),args.sample.resolve()),ensure_ascii=False,indent=2))
