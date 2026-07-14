import {pipeline} from '@huggingface/transformers';

type WordChunk = {text: string; timestamp: [number, number | null]};
let transcriberPromise: ReturnType<typeof createTranscriber> | null = null;

const createTranscriber = async () =>
  pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', {
    device: 'wasm',
    // q8 currently fails to initialize in ONNX Runtime on this Intel Mac.
    // Full precision is larger, but avoids the broken MatMulNBits session path.
    dtype: 'fp32',
    progress_callback: (progress) => self.postMessage({type: 'model-progress', progress}),
  });

self.onmessage = async (event: MessageEvent<{audio: Float32Array}>) => {
  try {
    self.postMessage({
      type: 'status',
      message: transcriberPromise
        ? 'Listening to the selected section…'
        : 'Loading the local transcription model…',
    });
    transcriberPromise ??= createTranscriber();
    const transcriber = await transcriberPromise;
    self.postMessage({type: 'status', message: 'Listening to the selected section…'});
    const result = await transcriber(event.data.audio, {
      return_timestamps: 'word',
      chunk_length_s: 25,
      stride_length_s: 4,
    });
    const output = Array.isArray(result) ? result[0] : result;
    self.postMessage({
      type: 'result',
      text: output.text,
      chunks: (output.chunks ?? []) as WordChunk[],
    });
  } catch (error) {
    transcriberPromise = null;
    const message = error instanceof Error ? error.message : 'Transcription failed';
    self.postMessage({
      type: 'error',
      message: message.includes('TransposeDQWeightsForMatMulNBits')
        ? 'The cached quantized model is incompatible. Refresh the editor and try again to load the full-precision model.'
        : message,
    });
  }
};
