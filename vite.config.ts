import react from '@vitejs/plugin-react';
import ffmpegPath from 'ffmpeg-static';
import {spawn} from 'node:child_process';
import {mkdir, readFile, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {defineConfig, type Plugin} from 'vite';

type RenderState = {
  running: boolean;
  status: 'idle' | 'rendering' | 'completed' | 'failed';
  output: string;
  logs: string[];
  progress: number | null;
  updatedAt: number;
  error?: string;
};

const readBody = async (request: NodeJS.ReadableStream) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
};

const runFfmpeg = (input: string, output: string) =>
  new Promise<void>((resolve, reject) => {
    if (!ffmpegPath) return reject(new Error('Local audio converter is unavailable'));
    const process = spawn(ffmpegPath, [
      '-y',
      '-i',
      input,
      '-vn',
      '-c:a',
      'pcm_s16le',
      '-ar',
      '48000',
      output,
    ]);
    let errorOutput = '';
    process.stderr.on('data', (chunk) => {
      errorOutput += String(chunk);
    });
    process.on('error', reject);
    process.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(errorOutput || `Audio conversion exited with code ${code}`)),
    );
  });

const localProjectApi = (): Plugin => ({
  name: 'local-project-api',
  configureServer(server) {
    const renderState: RenderState = {
      running: false,
      status: 'idle',
      output: 'out/LyricVisualizer.mp4',
      logs: [],
      progress: null,
      updatedAt: Date.now(),
    };
    const pushRenderLog = (chunk: Buffer | string) => {
      const ansiEscape = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
      const message = String(chunk).replace(ansiEscape, '').trim();
      const percentageMatch = message.match(/(\d+(?:\.\d+)?)%/);
      if (percentageMatch) {
        renderState.progress = Math.max(0, Math.min(100, Number(percentageMatch[1])));
      }
      renderState.updatedAt = Date.now();
      renderState.logs.push(message);
      renderState.logs = renderState.logs.filter(Boolean).slice(-25);
    };

    server.middlewares.use('/api/upload', async (request, response) => {
      if (request.method !== 'POST') return response.end('Method not allowed');
      try {
        const original = String(request.headers['x-file-name'] ?? 'media');
        const mediaType = String(request.headers['x-media-type'] ?? '');
        const safeName = path.basename(original).replace(/[^a-zA-Z0-9._-]/g, '-');
        const assetDirectory = path.resolve('public/assets');
        await mkdir(assetDirectory, {recursive: true});
        let filename = safeName;
        try {
          await readFile(path.join(assetDirectory, filename));
          filename = `${Date.now()}-${safeName}`;
        } catch {
          // The filename is available.
        }
        const uploadedPath = path.join(assetDirectory, filename);
        await writeFile(uploadedPath, await readBody(request));
        if (mediaType.startsWith('audio/') && path.extname(filename).toLowerCase() !== '.wav') {
          const stem = path.basename(filename, path.extname(filename));
          const normalizedName = `${Date.now()}-${stem}-normalized.wav`;
          await runFfmpeg(uploadedPath, path.join(assetDirectory, normalizedName));
          await unlink(uploadedPath);
          filename = normalizedName;
        }
        let proxySource: string | undefined;
        if (mediaType.startsWith('video/')) {
          const stem = path.basename(filename, path.extname(filename));
          const proxyName = `${stem}-proxy.mp4`;
          await new Promise<void>((resolve, reject) => {
            if (!ffmpegPath) return reject(new Error('Local video converter is unavailable'));
            const converter = spawn(ffmpegPath, [
              '-y',
              '-i',
              uploadedPath,
              '-vf',
              'scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2',
              '-c:v',
              'libx264',
              '-preset',
              'veryfast',
              '-crf',
              '25',
              '-pix_fmt',
              'yuv420p',
              '-movflags',
              '+faststart',
              '-c:a',
              'aac',
              '-b:a',
              '96k',
              path.join(assetDirectory, proxyName),
            ]);
            let errorOutput = '';
            converter.stderr.on('data', (chunk) => {
              errorOutput += String(chunk);
            });
            converter.on('error', reject);
            converter.on('close', (code) =>
              code === 0
                ? resolve()
                : reject(new Error(errorOutput || `Proxy creation exited with code ${code}`)),
            );
          });
          proxySource = `assets/${proxyName}`;
        }
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({source: `assets/${filename}`, proxySource}));
      } catch (error) {
        response.statusCode = 500;
        response.end(error instanceof Error ? error.message : 'Upload failed');
      }
    });
    server.middlewares.use('/api/project', async (request, response) => {
      if (request.method !== 'POST') return response.end('Method not allowed');
      try {
        const data = JSON.parse((await readBody(request)).toString('utf8'));
        await writeFile(
          path.resolve('src/project-data.json'),
          `${JSON.stringify(data, null, 2)}\n`,
        );
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({saved: true}));
      } catch (error) {
        response.statusCode = 400;
        response.end(error instanceof Error ? error.message : 'Save failed');
      }
    });
    server.middlewares.use('/api/open-output', async (request, response) => {
      if (request.method !== 'POST') return response.end('Method not allowed');

      try {
        const outputDirectory = path.resolve('out');
        await mkdir(outputDirectory, {recursive: true});
        const opener =
          process.platform === 'darwin'
            ? 'open'
            : process.platform === 'win32'
              ? 'explorer'
              : 'xdg-open';
        const target =
          process.platform === 'win32' ? outputDirectory.replace(/\//g, '\\') : outputDirectory;
        const openerProcess = spawn(opener, [target], {detached: true, stdio: 'ignore'});
        openerProcess.unref();
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({opened: true, path: outputDirectory}));
      } catch (error) {
        response.statusCode = 500;
        response.end(error instanceof Error ? error.message : 'Could not open output folder');
      }
    });
    server.middlewares.use('/api/render', async (request, response) => {
      if (request.method === 'GET') {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(renderState));
        return;
      }

      if (request.method !== 'POST') return response.end('Method not allowed');

      try {
        if (renderState.running) {
          response.statusCode = 409;
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify(renderState));
          return;
        }

        const body = (await readBody(request)).toString('utf8');
        if (body) {
          const data = JSON.parse(body);
          await writeFile(
            path.resolve('src/project-data.json'),
            `${JSON.stringify(data, null, 2)}\n`,
          );
        }

        renderState.running = true;
        renderState.status = 'rendering';
        renderState.error = undefined;
        renderState.logs = ['Starting render…'];
        renderState.progress = null;
        renderState.updatedAt = Date.now();

        const renderer = spawn('npm', ['run', 'render'], {
          cwd: process.cwd(),
          env: process.env,
        });

        renderer.stdout.on('data', pushRenderLog);
        renderer.stderr.on('data', pushRenderLog);
        renderer.on('error', (error) => {
          renderState.running = false;
          renderState.status = 'failed';
          renderState.error = error.message;
          renderState.updatedAt = Date.now();
          pushRenderLog(error.message);
        });
        renderer.on('close', (code) => {
          renderState.running = false;
          renderState.updatedAt = Date.now();
          if (code === 0) {
            renderState.status = 'completed';
            renderState.progress = 100;
            pushRenderLog(`Rendered ${renderState.output}`);
          } else {
            renderState.status = 'failed';
            renderState.error = `Render exited with code ${code}`;
            pushRenderLog(renderState.error);
          }
        });

        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(renderState));
      } catch (error) {
        response.statusCode = 500;
        response.end(error instanceof Error ? error.message : 'Render failed');
      }
    });
  },
});

export default defineConfig({plugins: [react(), localProjectApi()], publicDir: 'public'});
