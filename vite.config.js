import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const wasmFileName = 'matrix_sdk_crypto_wasm_bg.wasm';

function resolveMatrixCryptoWasm() {
  const candidates = [
    path.join(projectRoot, 'node_modules', '@matrix-org', 'matrix-sdk-crypto-wasm', 'pkg', wasmFileName),
    path.join(projectRoot, 'node_modules', 'matrix-js-sdk', 'node_modules', '@matrix-org', 'matrix-sdk-crypto-wasm', 'pkg', wasmFileName),
    path.join(projectRoot, 'node_modules', '.vite', 'deps', 'pkg', wasmFileName)
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

function matrixCryptoWasmPlugin() {
  const middleware = (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    let pathname;
    try {
      pathname = new URL(req.url ?? '/', 'http://vite.local').pathname;
    } catch {
      return next();
    }

    // Vite's optimized Matrix SDK requests the wasm-bindgen binary from this
    // virtual path. Without an explicit handler, SPA fallback can return
    // index.html (text/html), which WebAssembly.instantiateStreaming rejects.
    const isMatrixWasm = pathname.endsWith(`/pkg/${wasmFileName}`)
      && (pathname.includes('/node_modules/') || pathname.includes('/@fs/'));
    if (!isMatrixWasm) return next();

    const wasmPath = resolveMatrixCryptoWasm();
    if (!wasmPath) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end('Matrix Rust Crypto WASM asset was not found. Run npm.cmd install and verify @matrix-org/matrix-sdk-crypto-wasm is installed.');
      return;
    }

    let stat;
    try {
      stat = fs.statSync(wasmPath);
    } catch {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Matrix Rust Crypto WASM asset is unavailable.');
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/wasm');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-cache');
    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(wasmPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
      res.end('Failed to read Matrix Rust Crypto WASM asset.');
    });
    stream.pipe(res);
  };

  return {
    name: 'makabra-matrix-rust-crypto-wasm',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    generateBundle() {
      const wasmPath = resolveMatrixCryptoWasm();
      if (!wasmPath) {
        this.error(`Missing ${wasmFileName}. Run npm install before building MAKABRA.`);
      }
      const source = fs.readFileSync(wasmPath);
      // wasm-bindgen resolves the file relative to the generated SDK module.
      // Emit both supported relative locations to keep the runtime URL stable.
      this.emitFile({ type: 'asset', fileName: `assets/pkg/${wasmFileName}`, source });
      this.emitFile({ type: 'asset', fileName: `assets/${wasmFileName}`, source });
    }
  };
}

// Dev mode proxies Matrix API through the same origin. In production Caddy
// applies the same-origin routing shown in ops/Caddyfile.
export default defineConfig({
  plugins: [matrixCryptoWasmPlugin()],
  assetsInclude: ['**/*.wasm'],
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
    proxy: {
      '/_matrix': { target: 'http://127.0.0.1:8008', changeOrigin: true, ws: true },
      '/_synapse/client': { target: 'http://127.0.0.1:8008', changeOrigin: true, ws: true },
      '/.well-known/matrix': { target: 'http://127.0.0.1:8008', changeOrigin: true }
    }
  },
  preview: { host: 'localhost', port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsDir: 'assets'
  }
});
