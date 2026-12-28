import {
  BlobSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MATROSKA,
  MkvOutputFormat,
  MP4,
  Mp4OutputFormat,
  MPEG_TS,
  Output,
  QTFF,
  StreamTarget,
  WEBM,
  type EncodedPacket,
  type InputTrack,
} from "mediabunny";

// Built separately from the browser UI. Only already-downloaded bytes enter
// the demuxers. No manifests, URL inputs, decoders or encoders are used.
export default async function remux(
  file: Blob,
  audioFile: Blob | undefined,
  format: "mp4" | "mkv" | "m4a",
  signal: AbortSignal,
) {
  const input = (blob: Blob) =>
    new Input({
      source: new BlobSource(blob),
      formats: [MP4, QTFF, WEBM, MATROSKA, MPEG_TS],
    });
  const main = input(file);
  const extra = audioFile && input(audioFile);
  const container =
    format === "mkv"
      ? new MkvOutputFormat()
      : new Mp4OutputFormat({ fastStart: false });
  // Let Chromium back large exports with file storage. Muxers can seek back
  // and fill in headers without copying the entire video into an ArrayBuffer.
  let result = new Blob();
  const target = new StreamTarget(
    new WritableStream({
      write({ position, data }) {
        signal.throwIfAborted();
        if (position > result.size) throw Error("format");
        result = new Blob([
          result.slice(0, position),
          data,
          result.slice(position + data.length),
        ]);
      },
    }),
    { chunked: true, chunkSize: 4 * 1024 * 1024 },
  );
  const output = new Output({ format: container, target });
  try {
    const video = format !== "m4a" && (await main.getPrimaryVideoTrack());
    const audio = await (extra || main).getPrimaryAudioTrack();
    if (!audio && (extra || format === "m4a")) throw Error("noaudio");
    if (!video && format !== "m4a") throw Error("format");

    const transfers: (() => Promise<void>)[] = [];
    let offset = Infinity;
    async function copy(
      track: InputTrack,
      add: (packet: EncodedPacket, first: boolean) => Promise<void>,
    ) {
      const sink = new EncodedPacketSink(track);
      let first = true;
      for await (const packet of sink.packets()) {
        signal.throwIfAborted();
        const sample = offset
          ? packet.clone({ timestamp: packet.timestamp - offset })
          : packet;
        await add(sample, first);
        first = false;
      }
      if (first) throw Error("format");
    }
    if (
      (video && (await video.getInternalCodecId()) === "encv") ||
      (audio && (await audio.getInternalCodecId()) === "enca")
    )
      throw Error("protected");
    if (video) {
      const codec = await video.getCodec();
      if (!codec) throw Error("format");
      const source = new EncodedVideoPacketSource(codec);
      output.addVideoTrack(source, { rotation: await video.getRotation() });
      offset = await video.getFirstTimestamp();
      const meta = {
        decoderConfig: (await video.getDecoderConfig()) ?? undefined,
      };
      transfers.push(async () => {
        await copy(video, (packet, first) =>
          source.add(packet, first ? meta : undefined),
        );
        source.close();
      });
    }
    if (audio) {
      const codec = await audio.getCodec();
      if (!codec) throw Error("format");
      const source = new EncodedAudioPacketSource(codec);
      output.addAudioTrack(source);
      offset = Math.min(offset, await audio.getFirstTimestamp());
      const meta = {
        decoderConfig: (await audio.getDecoderConfig()) ?? undefined,
      };
      transfers.push(async () => {
        await copy(audio, (packet, first) =>
          source.add(packet, first ? meta : undefined),
        );
        source.close();
      });
    }
    signal.throwIfAborted();
    await output.start();
    await Promise.all(transfers.map((run) => run()));
    await output.finalize();
    return result.slice(
      0,
      result.size,
      format === "m4a" ? "audio/mp4" : container.mimeType,
    );
  } catch (error) {
    if (output.state === "started") await output.cancel();
    signal.throwIfAborted();
    if (
      error instanceof Error &&
      ["noaudio", "protected"].includes(error.message)
    )
      throw error;
    throw Error("format");
  } finally {
    main.dispose();
    extra?.dispose();
  }
}
