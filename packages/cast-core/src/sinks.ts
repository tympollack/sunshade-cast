import type { OpenCastFrame } from './openCastProtocol.js';

/**
 * Pluggable opt-in output sink interface for Open Cast v1 telemetry streams.
 * Disabled sinks (`enabled === false`) are skipped with zero serialization overhead.
 */
export interface ICastOutputSink {
  readonly name: string;
  enabled: boolean;
  send(frame: OpenCastFrame): void | Promise<void>;
  close(): void | Promise<void>;
}

/**
 * Fans out validated `OpenCastFrame` packets to all registered, enabled sinks.
 */
export class CastOutputSinkRouter {
  private readonly sinks: ICastOutputSink[] = [];

  register(sink: ICastOutputSink): void {
    this.sinks.push(sink);
  }

  list(): readonly ICastOutputSink[] {
    return this.sinks;
  }

  dispatch(frame: OpenCastFrame): void {
    for (const sink of this.sinks) {
      if (!sink.enabled) continue;
      void sink.send(frame);
    }
  }

  async closeAll(): Promise<void> {
    await Promise.all(this.sinks.map((sink) => sink.close()));
  }
}
