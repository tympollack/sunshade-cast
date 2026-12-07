import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

export class MockFFmpegProcess extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly stdin = new PassThrough();
  readonly kill = (signal?: NodeJS.Signals): boolean => {
    queueMicrotask(() => this.emit('exit', 0, signal ?? 'SIGTERM'));
    return true;
  };

  emitStderr(line: string): void {
    this.stderr.write(`${line}\n`);
  }

  exit(code = 0, signal: NodeJS.Signals | null = null): void {
    queueMicrotask(() => this.emit('exit', code, signal));
  }

  failToSpawn(message = 'spawn ffmpeg ENOENT'): void {
    queueMicrotask(() => this.emit('error', new Error(message)));
  }
}

export function createDeterministicBackoff(sequence: number[]): () => number {
  let index = 0;
  return () => {
    const value = sequence[Math.min(index, sequence.length - 1)] ?? 0;
    index += 1;
    return value;
  };
}
