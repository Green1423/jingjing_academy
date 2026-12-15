#!/usr/bin/env node
/**
 * Launcher for `pnpm tauri ...` that fixes two common Windows dev pitfalls:
 *   1. rustup's ~/.cargo/bin is missing from the inherited PATH, so the Tauri
 *      CLI fails with "failed to run 'cargo metadata' ... program not found".
 *   2. rustup's default toolchain is MSVC on a machine without link.exe; this
 *      project's documented Windows toolchain is the GNU one.
 *
 * Existing caller values always win. Non-Windows platforms only get the
 * cargo-bin PATH fallback.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env };
const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
const pathParts = (env[pathKey] ?? '').split(path.delimiter).filter(Boolean);
const cargoBin = path.join(homedir(), '.cargo', 'bin');

const cargoBinAlreadyPresent = pathParts.some(
  (entry) => path.resolve(entry).toLowerCase() === path.resolve(cargoBin).toLowerCase(),
);
if (existsSync(cargoBin) && !cargoBinAlreadyPresent) {
  env[pathKey] = [cargoBin, ...pathParts].join(path.delimiter);
}

if (process.platform === 'win32' && !env.RUSTUP_TOOLCHAIN) {
  env.RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-gnu';
}

const cliPath = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
if (!existsSync(cliPath)) {
  console.error('找不到 @tauri-apps/cli，请先在项目根目录运行 pnpm install。');
  process.exit(1);
}

const args = process.argv.slice(2);
const isDev = args[0] === 'dev';
const hasUserConfig = args.some(
  (arg) => arg === '--config' || arg === '-c' || arg.startsWith('--config='),
);

// `tauri dev` uses a workspace-local data root. This keeps dev data independent
// from the installed app (whose WebView2 profile can lock the default folder),
// and makes dev work in sandboxed terminals that only allow writes in the repo.
if (isDev && !hasUserConfig) {
  const devData = path.join(root, '.tmp', 'dev-data');
  const devConfig = path.join(root, '.tmp', 'tauri-dev-config.json');
  mkdirSync(devData, { recursive: true });
  writeFileSync(
    devConfig,
    JSON.stringify({ app: { appDirectoriesOverride: devData } }, null, 2),
  );
  args.push('--config', devConfig);
}

const child = spawn(process.execPath, [cliPath, ...args], {
  cwd: process.cwd(),
  env,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error(`无法启动 Tauri CLI: ${error.message}`);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    console.error(`Tauri CLI 被信号终止: ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});
