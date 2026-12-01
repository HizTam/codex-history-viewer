import wasmBytes from "./zstd.wasm";

let instancePromise;

// The session reader serializes access to this decoder.
export class Zstd {
  #api;
  #context;
  #remaining;

  static load() {
    instancePromise ??= WebAssembly.instantiate(wasmBytes, {}).then(({ instance }) => new Zstd(instance.exports));
    return instancePromise;
  }

  constructor(api) {
    this.#api = api;
    api._initialize();
    this.#context = api.ZSTD_createDCtx();
    if (!this.#context) throw new Error("Could not allocate the Zstandard decoder context.");
  }

  version() {
    const number = this.#api.ZSTD_versionNumber();
    return [Math.floor(number / 10000), Math.floor(number / 100) % 100, number % 100].join(".");
  }

  resetDecompression() {
    this.#remaining = undefined;
    this.#check(this.#api.chv_zstd_reset(this.#context), "Could not reset the Zstandard decoder.");
  }

  compress(bytes) {
    if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected Zstandard input bytes.");
    const api = this.#api;
    const capacity = this.#check(api.ZSTD_compressBound(bytes.length), "Zstandard input is too large.");
    const input = this.#allocate(bytes.length);
    let output = 0;
    try {
      output = this.#allocate(capacity);
      this.#view(input, bytes.length).set(bytes);
      const length = this.#check(api.ZSTD_compress(output, capacity, input, bytes.length, 3), "Zstandard compression failed.");
      if (length > capacity) throw new Error("Invalid Zstandard output length.");
      return this.#view(output, length).slice();
    } finally {
      api.free(output);
      api.free(input);
    }
  }

  decompressChunk(bytes) {
    if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected Zstandard input bytes.");
    if (bytes.length === 0) return new Uint8Array();
    const api = this.#api;
    const capacity = api.ZSTD_DStreamOutSize();
    const input = this.#allocate(bytes.length);
    let output = 0;
    let positions = 0;
    try {
      output = this.#allocate(capacity);
      positions = this.#allocate(8);
      this.#view(input, bytes.length).set(bytes);
      const chunks = [];
      let offset = 0;
      let flush = false;
      while (offset < bytes.length || flush) {
        const remaining = this.#check(
          api.chv_zstd_decode(this.#context, input + offset, bytes.length - offset, output, capacity, positions),
          "Invalid Zstandard stream.",
        );
        // The decoder may have grown linear memory during the call.
        const view = new DataView(api.memory.buffer, positions, 8);
        const consumed = view.getUint32(0, true);
        const produced = view.getUint32(4, true);
        if (consumed > bytes.length - offset || produced > capacity) throw new Error("Invalid Zstandard stream positions.");
        this.#remaining = remaining;
        if (consumed === 0 && produced === 0) {
          if (offset < bytes.length) throw new Error("Zstandard decoding made no progress.");
          break;
        }
        offset += consumed;
        if (produced > 0) chunks.push(this.#view(output, produced).slice());
        // A complete frame can fill the buffer exactly without a follow-up call.
        flush = produced === capacity && remaining !== 0;
      }
      return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
    } finally {
      api.free(positions);
      api.free(output);
      api.free(input);
    }
  }

  decompressEnd() {
    if (this.#remaining === undefined) throw new Error("Empty Zstandard input is not a completed frame.");
    if (this.#remaining !== 0) throw new Error("Truncated Zstandard input.");
  }

  #check(value, message) {
    if (this.#api.ZSTD_isError(value)) {
      throw new Error(this.#api.chv_zstd_limit_error(value) ? "Zstandard exceeded the decoder window or memory limit." : message);
    }
    if (value < 0) throw new Error(message);
    return value;
  }

  #allocate(size) {
    const address = this.#api.malloc(Math.max(1, size));
    if (!address) throw new Error("Could not allocate Zstandard WASM memory.");
    return address;
  }

  #view(address, length) {
    return new Uint8Array(this.#api.memory.buffer, address, length);
  }
}
