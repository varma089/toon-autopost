# The reel's voices. Reads one JSON line per sentence, answers with the sound and the moment each word starts.
# Free and open: Kokoro (Apache 2.0), run on this machine. No AI service, no fee.
import sys, json, re, base64, subprocess, os
import numpy as np, onnx, onnxruntime as ort
from kokoro_onnx import Kokoro
D = os.environ.get('VOICE_DIR', 'voice-files')
NARRATOR = os.environ.get('NARRATOR', 'am_puck')
# the website's own voice numbers -> a better voice of the same kind
WHO = {0: 'am_liam', 1: 'bf_emma', 2: 'am_fenrir' if NARRATOR == 'am_onyx' else 'am_onyx', 3: 'af_sarah', 4: 'am_michael', 5: 'af_heart', 6: 'am_echo', 7: 'af_bella', 20: NARRATOR}
m = onnx.load(f'{D}/kokoro-v1.0.onnx')
DUR = '/encoder/Clip_output_0'  # how long each sound lasts, which the model works out anyway
m.graph.output.append(onnx.helper.make_tensor_value_info(DUR, onnx.TensorProto.FLOAT, None))
s = ort.InferenceSession(m.SerializeToString(), providers=['CPUExecutionProvider']); del m
k = Kokoro.from_session(s, f'{D}/voices-v1.0.bin')

def polish(a, deep):  # fuller low end, clear words, steady loudness
    f = 'highpass=f=60,' + ('bass=g=5:f=130:w=0.8,' if deep else 'bass=g=2:f=150:w=0.8,') + 'equalizer=f=350:t=q:w=1:g=-2,treble=g=3:f=4000,acompressor=threshold=-20dB:ratio=3.5:attack=6:release=90:makeup=2,alimiter=limit=0.9:level=0:latency=1'
    F = ['-f', 'f32le', '-ar', '24000', '-ac', '1']
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', *F, '-i', '-', '-af', f, *F, '-'], input=a.tobytes(), capture_output=True, check=True).stdout, np.float32)

def speak(d):
    v = WHO.get(d['sid'], NARRATOR); V = k.tokenizer.vocab
    ph = [c for c in k.tokenizer.phonemize(d['text'], 'en-gb' if v[0] == 'b' else 'en-us').strip() if c in V][:500]
    ids = [0, *[V[c] for c in ph], 0]
    a, du = s.run(['audio', DUR], {'tokens': np.array([ids], np.int64), 'style': k.get_voice_style(v)[len(ph) - 1].reshape(1, 256).astype(np.float32), 'speed': np.array([min(1.8, max(.6, d['speed']))], np.float32)})
    a = np.asarray(a, np.float32).ravel(); du = np.asarray(du, float).ravel()
    if len(du) != len(ids): raise ValueError('word times are missing')
    q = len(a) / 24000 / du.sum(); x = du[0] * q; cl = []; cur = None; fresh = True
    for i, c in enumerate(ph):
        e = x + du[i + 1] * q
        if c in '.,!?;:—…': cur = None; fresh = True
        elif c == ' ': fresh = True
        elif c not in '"“”()':
            if cur is None: cur = {'w': [], 'e': 0}; cl.append(cur); fresh = True
            if fresh: cur['w'].append(x); fresh = False
            cur['e'] = e
        x = e
    return {'a': base64.b64encode(polish(a, d['sid'] in (2, 20)).astype('<f4').tobytes()).decode(), 'cl': cl}

print(json.dumps({'ready': 1}), flush=True)
for line in sys.stdin:
    try: r = speak(json.loads(line))
    except Exception as e: r = {'err': f'{type(e).__name__}: {e}'}
    print(json.dumps(r), flush=True)
